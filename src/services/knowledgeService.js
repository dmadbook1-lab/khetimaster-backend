import KnowledgeDay from '../models/KnowledgeDay.js';
import { KNOWLEDGE_LANGUAGES } from '../data/knowledgeLanguages.js';
import { askJson, hasAiKey, isRepetitive } from './knowledgeAi.js';
import { fetchNews } from './knowledgeNews.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
const NEWS_REFRESH_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_MS = 2 * 60 * 1000;
export const CATEGORIES = ['crops', 'soil', 'pests', 'livestock', 'market', 'technology'];

export const indiaDate = (now = Date.now()) =>
  new Date(now + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

const running = new Map(); // key -> promise, so parallel requests share one generation
const failedAt = new Map();

function once(key, task) {
  if (running.has(key)) return running.get(key);
  if (Date.now() - (failedAt.get(key) || 0) < RETRY_AFTER_MS) {
    return Promise.reject(new Error('Recently failed, retrying shortly'));
  }
  const promise = task()
    .then((value) => {
      failedAt.delete(key);
      return value;
    })
    .catch((error) => {
      failedAt.set(key, Date.now());
      console.error(`Knowledge ${key} failed:`, error.message);
      throw error;
    })
    .finally(() => running.delete(key));
  running.set(key, promise);
  return promise;
}

const save = (date, lang, fields) =>
  KnowledgeDay.findOneAndUpdate(
    { date, lang },
    { $set: fields, $setOnInsert: { expiresAt: new Date(Date.now() + KEEP_DAYS * DAY_MS) } },
    { upsert: true, returnDocument: 'after' },
  ).lean();

/* ---------------- English master ---------------- */

const isArticle = (a) => a?.title && a?.summary && Array.isArray(a.body) && a.body.length >= 2;

async function writeMaster(date) {
  const recent = await KnowledgeDay.find({ lang: 'en', date: { $lt: date } })
    .sort({ date: -1 })
    .limit(14)
    .lean();
  const used = recent.flatMap((d) => [
    ...d.articles.map((a) => a.title),
    ...d.tips.map((t) => t.text.slice(0, 80)),
    ...d.facts.map((f) => f.text.slice(0, 80)),
  ]);

  const answer = await askJson(
    'You are an agronomy writer for small farmers in India. Write today\'s knowledge bulletin in simple ' +
      'English, suited to the season on the given date (kharif, rabi or zaid). Return JSON ' +
      '{"articles":[{"category","title","summary","body":[paragraph,...]}],"tips":[{"category","text"}],' +
      '"facts":[{"text"}]}. Exactly 6 articles, one per category, each with a one-sentence summary and ' +
      '4 short practical paragraphs; 6 tips of 1-2 sentences, one per category; 3 interesting farming facts. ' +
      `Categories: ${CATEGORIES.join(', ')}. ` +
      'Give only well established practice. Never state pesticide or veterinary drug doses, current prices, ' +
      'weather forecasts, scheme amounts or deadlines, and do not invent statistics or studies; for those, ' +
      'tell the farmer to ask the local Krishi Vigyan Kendra, vet or mandi. ' +
      'Choose subjects that differ from every item in "alreadyPublished".',
    { date, alreadyPublished: used },
    { temperature: 0.8 },
  );

  const articles = (answer.articles || []).filter(isArticle);
  const tips = (answer.tips || []).filter((t) => t?.text);
  const facts = (answer.facts || []).filter((f) => f?.text);
  if (articles.length < 4 || tips.length < 4) throw new Error('Incomplete bulletin');

  return save(date, 'en', { articles, tips, facts });
}

const getMaster = (date) =>
  once(`master:${date}`, async () => {
    const doc = await KnowledgeDay.findOne({ date, lang: 'en' }).lean();
    return doc?.articles.length ? doc : writeMaster(date);
  });

/* ---------------- translation ---------------- */

async function translate(lang, input, isValid) {
  const { name } = KNOWLEDGE_LANGUAGES[lang];
  const system =
    `Translate every text value of this JSON into ${name} for Indian farmers, using simple everyday words. ` +
    'Keep the same keys and array lengths. Keep "category" values in English. Return only the JSON object.';

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const output = await askJson(system, input, { temperature: 0.2 });
    if (isValid(output)) return output;
  }
  throw new Error(`Translation to ${lang} was not usable`);
}

async function writeTranslation(date, lang) {
  const master = await getMaster(date);
  const { script } = KNOWLEDGE_LANGUAGES[lang];
  const inScript = (...texts) =>
    texts.every((t) => typeof t === 'string' && script.test(t) && !isRepetitive(t));

  const [articles, extras] = await Promise.all([
    Promise.all(
      master.articles.map(async ({ category, title, summary, body }) => {
        const out = await translate(
          lang,
          { title, summary, body },
          (o) => o.body?.length === body.length && inScript(o.title, o.summary, ...o.body),
        );
        return { category, title: out.title, summary: out.summary, body: out.body };
      }),
    ),
    translate(
      lang,
      { tips: master.tips.map((t) => t.text), facts: master.facts.map((f) => f.text) },
      (o) =>
        o.tips?.length === master.tips.length &&
        o.facts?.length === master.facts.length &&
        inScript(...o.tips, ...o.facts),
    ),
  ]);

  return save(date, lang, {
    articles,
    tips: master.tips.map((t, i) => ({ category: t.category, text: extras.tips[i] })),
    facts: extras.facts.map((text) => ({ text })),
  });
}

/* ---------------- a day in one language ---------------- */

const updateNews = (date, lang) =>
  once(`news:${date}:${lang}`, async () => {
    const news = await fetchNews(lang);
    if (!news.length) throw new Error('No news found');
    return save(date, lang, { news, newsFetchedAt: new Date() });
  });

export const buildDay = (date, lang) =>
  once(`day:${date}:${lang}`, async () => {
    let doc = await KnowledgeDay.findOne({ date, lang }).lean();
    if (!doc?.articles.length) {
      doc = lang === 'en' ? await getMaster(date) : await writeTranslation(date, lang);
    }
    // news is an extra: the day is still served when the feed is unavailable
    if (!doc.news.length) doc = await updateNews(date, lang).catch(() => doc);
    return doc;
  });

const latestReady = (lang) =>
  KnowledgeDay.findOne({ lang, 'articles.0': { $exists: true } })
    .sort({ date: -1 })
    .lean();

/*
 * Today's content. While today is still being written, the last day in the
 * same language is returned with `preparing: true` - never another language.
 */
export async function getKnowledge(lang) {
  const date = indiaDate();
  const today = await KnowledgeDay.findOne({ date, lang }).lean();

  if (today?.articles.length) {
    // the English master is saved before anyone has collected its news
    if (!today.newsFetchedAt) {
      return { day: await updateNews(date, lang).catch(() => today), preparing: false };
    }
    if (Date.now() - today.newsFetchedAt > NEWS_REFRESH_MS) updateNews(date, lang).catch(() => {});
    return { day: today, preparing: false };
  }

  if (!hasAiKey()) return { day: await latestReady(lang), preparing: false };

  const task = buildDay(date, lang);
  const earlier = await latestReady(lang);
  if (earlier) {
    task.catch(() => {});
    return { day: earlier, preparing: true };
  }
  return { day: await task, preparing: false };
}

/* English, Hindi, Marathi and every language read in the last week. */
export async function prepareToday() {
  if (!hasAiKey()) return { prepared: [] };
  const date = indiaDate();
  const active = await KnowledgeDay.distinct('lang', {
    date: { $gte: indiaDate(Date.now() - 7 * DAY_MS) },
  });
  const prepared = [];
  for (const lang of new Set(['en', 'hi', 'mr', ...active])) {
    if (!KNOWLEDGE_LANGUAGES[lang] || KNOWLEDGE_LANGUAGES[lang].unsupported) continue;
    await buildDay(date, lang)
      .then(() => prepared.push(lang))
      .catch(() => {});
  }
  return { date, prepared };
}

export const latestEnglishDay = () => latestReady('en');
