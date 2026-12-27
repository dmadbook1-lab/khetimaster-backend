import axios from 'axios';

/*
 * One web-searching OpenAI request that answers in JSON. `pages` are the
 * pages the search actually opened, so a made-up source can be rejected.
 */
export async function research(prompt) {
  const { data } = await axios.post(
    'https://api.openai.com/v1/responses',
    {
      // gpt-4.1-mini reports the pages it opened; keep that when changing model
      model: process.env.SCHEME_MODEL || 'gpt-4.1-mini',
      tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'IN' } }],
      tool_choice: 'required',
      include: ['web_search_call.action.sources'],
      temperature: 0.1,
      input: `${prompt}\nReply with one JSON object only, without markdown or citations inside the text.`,
    },
    {
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      timeout: 180000,
    },
  );

  const pages = new Set();
  let text = '';
  for (const item of data.output || []) {
    for (const source of item.action?.sources || []) pages.add(pageKey(source.url));
    if (item.action?.url) pages.add(pageKey(item.action.url));
    for (const part of item.content || []) {
      text += part.text || '';
      for (const note of part.annotations || []) pages.add(pageKey(note.url));
    }
  }
  pages.delete('');

  return { json: JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)), pages };
}

const parse = (url) => {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed : null;
  } catch {
    return null;
  }
};

const hostOf = (url) => parse(url)?.hostname.replace(/^www\./, '') || '';

// the same page however it was linked: no protocol, "www", tracking or slash
function pageKey(url) {
  const parsed = parse(url);
  if (!parsed) return '';
  parsed.searchParams.delete('utm_source');
  return `${hostOf(url)}${parsed.pathname.replace(/\/$/, '')}${parsed.search}`.toLowerCase();
}

// government domains, plus the official portals that sit outside them
const OFFICIAL = /(^|\.)(gov\.in|nic\.in|maandhan\.in)$/;

export const isOfficialUrl = (url) => OFFICIAL.test(hostOf(url));

export const isSourced = (url, pages) => isOfficialUrl(url) && pages.has(pageKey(url));
