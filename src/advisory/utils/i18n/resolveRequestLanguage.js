import {normalizeAdvisoryLanguage} from './advisoryLanguages.js';

/**
 * Language the app is asking for: `?lang=` first, then `Accept-Language`
 * (`hi-IN,en;q=0.8` → `hi`). Unsupported or missing values give `en`.
 */
export const resolveRequestLanguage = req =>
  normalizeAdvisoryLanguage(
    String(req.query?.lang || req.headers?.['accept-language'] || 'en')
      .trim()
      .split(/[-_,;]/)[0],
  );
