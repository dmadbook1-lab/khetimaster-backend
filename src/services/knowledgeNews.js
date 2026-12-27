import axios from 'axios';
import Parser from 'rss-parser';

import { KNOWLEDGE_LANGUAGES } from '../data/knowledgeLanguages.js';
import { askJson, isRepetitive } from './knowledgeAi.js';

const parser = new Parser({ customFields: { item: ['source'] } });
const NEWS_COUNT = 8;
const MAX_AGE_MS = 4 * 24 * 60 * 60 * 1000;

async function fetchHeadlines(lang, query) {
  const code = lang === 'en' || KNOWLEDGE_LANGUAGES[lang].news ? lang : 'en';

  const { data } = await axios.get('https://news.google.com/rss/search', {
    params: { q: query, hl: code === 'en' ? 'en-IN' : code, gl: 'IN', ceid: `IN:${code}` },
    timeout: 20000,
    responseType: 'text',
    headers: { 'User-Agent': 'KhetiMaster/1.0' },
  });
  const feed = await parser.parseString(data);

  return feed.items
    .map((item) => {
      const source = String(item.source?._ || item.source || '').trim();
      const title = String(item.title || '').trim();
      return {
        // Google News appends " - Publisher" to every headline
        title: source && title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title,
        source,
        url: item.link,
        publishedAt: new Date(item.isoDate || item.pubDate),
      };
    })
    .filter((n) => n.title && n.url && Date.now() - n.publishedAt.getTime() < MAX_AGE_MS)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, 30);
}

/*
 * The most useful of the latest headlines for a farmer, in `lang`.
 */
export async function fetchNews(lang) {
  const native = KNOWLEDGE_LANGUAGES[lang].news;
  const headlines = await fetchHeadlines(lang, `${native || 'agriculture farmers India'} when:3d`);
  if (!headlines.length) return [];

  const { name, script } = KNOWLEDGE_LANGUAGES[lang];
  const translate = !native && lang !== 'en';

  const answer = await askJson(
    `You pick news for Indian farmers. From the numbered headlines choose up to ${NEWS_COUNT} that are ` +
      'most useful to a farmer (crops, weather, prices, schemes, livestock, farm technology). Skip crime, ' +
      'accidents, party politics, foreign news and repeats of the same story. ' +
      (translate
        ? `Translate each chosen headline faithfully into ${name}. Return JSON {"picks":[{"i":number,"title":string}]}.`
        : 'Return JSON {"picks":[{"i":number}]}.'),
    headlines.map((h, i) => ({ i, title: h.title })),
    { temperature: 0.1 },
  );

  const seen = new Set();
  return (answer.picks || [])
    .filter((p) => headlines[p.i] && !seen.has(p.i) && seen.add(p.i))
    .filter((p) => !translate || (script.test(p.title || '') && !isRepetitive(p.title)))
    .slice(0, NEWS_COUNT)
    .map((p) => (translate ? { ...headlines[p.i], title: p.title } : headlines[p.i]));
}

/* Headlines of a search, keeping those about `about`. */
export async function fetchPickedNews(lang, { query, about }) {
  const headlines = await fetchHeadlines(lang, query);
  if (!headlines.length) return [];

  const answer = await askJson(
    `From the numbered headlines choose up to ${NEWS_COUNT} that are about ${about}. Skip crime, party ` +
      'politics and repeats of the same story. Return JSON {"picks":[number]}.',
    headlines.map((h, i) => ({ i, title: h.title })),
    { temperature: 0.1 },
  );

  return [...new Set(answer.picks || [])].map((i) => headlines[i]).filter(Boolean).slice(0, NEWS_COUNT);
}
