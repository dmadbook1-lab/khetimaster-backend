import { KNOWLEDGE_LANGUAGES } from '../data/knowledgeLanguages.js';
import { getKnowledge } from '../services/knowledgeService.js';

export async function todaysKnowledge(req, res) {
  const lang = String(req.query.lang || 'en');
  if (!Object.hasOwn(KNOWLEDGE_LANGUAGES, lang)) {
    return res.status(400).json({ success: false, message: 'Unsupported language' });
  }

  if (KNOWLEDGE_LANGUAGES[lang].unsupported) {
    return res.json({ success: true, unsupported: true, data: null });
  }

  try {
    const { day, preparing } = await getKnowledge(lang);
    if (!day) {
      return res.status(503).json({ success: false, message: 'Content is not ready yet' });
    }
    const { date, articles, tips, facts, news } = day;
    return res.json({ success: true, preparing, data: { date, lang, articles, tips, facts, news } });
  } catch (error) {
    console.error('Knowledge request failed:', error.message);
    return res.status(503).json({ success: false, message: 'Content is not ready yet' });
  }
}
