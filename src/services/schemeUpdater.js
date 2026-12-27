import Scheme from '../models/Scheme.js';
import SchemeNews from '../models/SchemeNews.js';
import seedSchemes from '../data/govSchemes.js';
import { hasAiKey } from './knowledgeAi.js';
import { fetchPickedNews } from './knowledgeNews.js';
import { indiaDate } from './knowledgeService.js';
import { isOfficialUrl, isSourced, research } from './schemeResearch.js';
import { LANGUAGES, translateSchemes } from './schemeTranslator.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const VERIFY_PER_DAY = 4;
const NEW_PER_DAY = 5;
const NEW_FOR_DAYS = 30;

const LOOK = {
  'Income Support': ['users', 'green'],
  Insurance: ['shield', 'orange'],
  Credit: ['credit', 'blue'],
  Subsidy: ['wallet', 'purple'],
  Soil: ['sprout', 'green'],
  Irrigation: ['droplet', 'blue'],
  Energy: ['sun', 'yellow'],
  Market: ['store', 'purple'],
  Pension: ['wallet', 'orange'],
  Infrastructure: ['store', 'blue'],
  Fisheries: ['droplet', 'blue'],
  Organic: ['sprout', 'green'],
  Processing: ['store', 'orange'],
  Horticulture: ['sprout', 'yellow'],
};

const NEWS_QUERIES = {
  en: 'farmer scheme subsidy yojana',
  hi: 'किसान योजना अनुदान',
  mr: 'शेतकरी योजना अनुदान',
};

const list = (value) =>
  Array.isArray(value) ? value.map((v) => String(v).trim()).filter(Boolean) : [];
const text = (value) => (typeof value === 'string' ? value.trim() : '');

const FILLER = new Set(
  'pradhan mantri pm chief minister mukhyamantri yojana scheme mission national maharashtra the of for and krishi kisan farmer farmers'.split(' '),
);
const words = (name) =>
  new Set(
    String(name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !FILLER.has(w)),
  );

// "PM Kisan Samman Nidhi" and "PM-KISAN Samman Nidhi Yojana" are one scheme
export const isSameScheme = (a, b) => {
  if (a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '')) return true;
  const [x, y] = [words(a), words(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared >= 2 && shared / Math.min(x.size, y.size) >= 0.6;
};

async function addMissingSeeds() {
  for (const [order, { id, ...data }] of seedSchemes.entries()) {
    await Scheme.updateOne({ slug: id }, { $setOnInsert: { ...data, slug: id, order } }, { upsert: true });
  }
}

/* Re-check the schemes that were verified longest ago. */
async function verifyOldest() {
  const docs = await Scheme.find({ isActive: true }).sort({ checkedAt: 1 }).limit(VERIFY_PER_DAY).lean();
  let changed = 0;

  for (const doc of docs) {
    try {
      // recorded even when nothing can be confirmed, so the queue keeps moving
      await Scheme.updateOne({ _id: doc._id }, { $set: { checkedAt: new Date() } });
      const current = {
        name: doc.name, desc: doc.desc, benefits: doc.benefits, eligibility: doc.eligibility,
        exclusions: doc.exclusions, documents: doc.documents, steps: doc.steps, helpline: doc.helpline,
      };
      const { json, pages } = await research(
        `Today is ${indiaDate()}. Search official Indian government websites for the latest rules of this ` +
          `scheme: ${JSON.stringify(current)}\nIf amounts, eligibility, dates, documents and steps still hold, ` +
          'return {"changed":false,"sourceUrl":string}. Only if an official page shows something materially ' +
          'different or important and missing, return {"changed":true,"changeNote":"one sentence on what ' +
          'changed","desc","benefits":[],"eligibility":[],"exclusions":[],"documents":[],"steps":[],' +
          '"helpline","sourceUrl"} with complete updated lists. sourceUrl is the exact address of an official ' +
          'page you opened. Rewording is not a change. Never guess.',
      );
      if (!isSourced(json.sourceUrl, pages)) continue;

      const set = { verifiedAt: new Date(), sourceUrl: json.sourceUrl };
      if (json.changed === true && text(json.changeNote)) {
        for (const field of ['benefits', 'eligibility', 'exclusions', 'documents', 'steps']) {
          if (list(json[field]).length) set[field] = list(json[field]);
        }
        for (const field of ['desc', 'helpline']) if (text(json[field])) set[field] = text(json[field]);
        Object.assign(set, { changeNote: text(json.changeNote), changedAt: new Date(), previous: current });
        changed += 1;
      }
      await Scheme.updateOne({ _id: doc._id }, { $set: set });
    } catch (error) {
      console.error(`Verify scheme ${doc.slug} failed:`, error.message);
    }
  }
  return changed;
}

/* Look for schemes that are not in the catalogue yet. */
async function discover() {
  const states = process.env.SCHEME_STATES || 'Maharashtra';
  const known = (await Scheme.find().select('name').lean()).map((d) => d.name);

  const { json, pages } = await research(
    `Today is ${indiaDate()}. Search official Indian government websites for up to ${NEW_PER_DAY} schemes ` +
      `open to farmers now (agriculture, horticulture, livestock, fisheries), from the Government of India ` +
      `or the state government of ${states}, preferring recently announced or updated ones, that are NOT in ` +
      `this list: ${JSON.stringify(known)}\n` +
      'Only schemes a farmer can apply to (not laws, policies or announcements), and only when the page ' +
      'states concrete benefits (amounts, rates or items given) and who can apply; return fewer entries ' +
      'rather than vague ones. Pick the closest category.\n' +
      `Return {"schemes":[{"name","category","level":"Central"|"State",` +
      '"state","desc","benefits":[],"eligibility":[],"exclusions":[],"documents":[],"steps":[],"applyUrl",' +
      `"officialUrl","helpline","sourceUrl"}]}. category is one of: ${Object.keys(LOOK).join(', ')}. ` +
      'sourceUrl is the exact address of an official page you opened that describes the scheme as running ' +
      'now (not an old report, survey or budget document). Leave a field empty rather than guess.',
  );

  let added = 0;
  for (const item of (json.schemes || []).slice(0, NEW_PER_DAY)) {
    const name = text(item.name);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
    const complete = list(item.benefits).length && list(item.eligibility).length && list(item.steps).length;
    if (!slug || !complete || !LOOK[item.category] || !isSourced(item.sourceUrl, pages)) continue;
    if (known.some((other) => isSameScheme(other, name))) continue;

    const officialUrl = isOfficialUrl(item.officialUrl) ? item.officialUrl : item.sourceUrl;
    const [icon, color] = LOOK[item.category];
    await Scheme.updateOne(
      { slug },
      {
        $setOnInsert: {
          slug, name, icon, color,
          category: item.category,
          level: item.level === 'State' ? 'State' : 'Central',
          state: item.level === 'State' ? text(item.state) || states : '',
          desc: text(item.desc),
          benefits: list(item.benefits),
          eligibility: list(item.eligibility),
          exclusions: list(item.exclusions),
          documents: list(item.documents),
          steps: list(item.steps),
          helpline: text(item.helpline),
          officialUrl,
          applyUrl: isOfficialUrl(item.applyUrl) ? item.applyUrl : officialUrl,
          sourceUrl: item.sourceUrl,
          verifiedAt: new Date(),
          auto: true,
          isNew: true,
          order: 100 + known.length,
        },
      },
      { upsert: true },
    );
    known.push(name);
    added += 1;
  }
  return added;
}

async function updateNews() {
  const date = indiaDate();
  for (const [lang, query] of Object.entries(NEWS_QUERIES)) {
    try {
      const items = await fetchPickedNews(lang, {
        query: `${query} when:4d`,
        about: 'government schemes, subsidies, insurance, loans or payments for Indian farmers',
      });
      if (!items.length) continue;
      await SchemeNews.updateOne(
        { date, lang },
        { $set: { items }, $setOnInsert: { expiresAt: new Date(Date.now() + 14 * DAY_MS) } },
        { upsert: true },
      );
    } catch (error) {
      console.error(`Scheme news ${lang} failed:`, error.message);
    }
  }
}

let running = null;

export function updateSchemes() {
  if (!hasAiKey()) return Promise.resolve({ skipped: 'no OPENAI_API_KEY' });

  running =
    running ||
    (async () => {
      await addMissingSeeds();
      await updateNews();
      const added = await discover().catch((error) => {
        console.error('Scheme discovery failed:', error.message);
        return 0;
      });
      const changed = await verifyOldest();
      await Scheme.updateMany(
        { auto: true, isNew: true, createdAt: { $lt: new Date(Date.now() - NEW_FOR_DAYS * DAY_MS) } },
        { $set: { isNew: false } },
      );
      const translated = await translateSchemes();
      return { added, changed, translated, languages: Object.keys(LANGUAGES) };
    })().finally(() => {
      running = null;
    });

  return running;
}

export const ranToday = () => SchemeNews.exists({ date: indiaDate() });
