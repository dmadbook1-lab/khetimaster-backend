/*
 * The app's languages. `script` is used to reject an answer that came back
 * in the wrong language; `unsupported` marks languages the AI cannot write
 * usably (the app says so instead of showing another language); `news` marks Google News editions that publish in
 * that language (the others get translated English headlines).
 */
const devanagari = /\p{Script=Devanagari}/u;
const bengali = /\p{Script=Bengali}/u;
const arabic = /\p{Script=Arabic}/u;

export const KNOWLEDGE_LANGUAGES = {
  en: { name: 'English', script: /[A-Za-z]/ },
  hi: { name: 'Hindi', script: devanagari, news: 'खेती किसान' },
  mr: { name: 'Marathi', script: devanagari, news: 'शेती शेतकरी' },
  bn: { name: 'Bengali', script: bengali, news: 'কৃষি কৃষক' },
  ta: { name: 'Tamil', script: /\p{Script=Tamil}/u, news: 'விவசாயம் விவசாயிகள்' },
  te: { name: 'Telugu', script: /\p{Script=Telugu}/u, news: 'వ్యవసాయం రైతులు' },
  ml: { name: 'Malayalam', script: /\p{Script=Malayalam}/u, news: 'കൃഷി കർഷകർ' },
  gu: { name: 'Gujarati', script: /\p{Script=Gujarati}/u, news: 'ખેતી ખેડૂત' },
  pa: { name: 'Punjabi (Gurmukhi)', script: /\p{Script=Gurmukhi}/u, news: 'ਖੇਤੀ ਕਿਸਾਨ' },
  kn: { name: 'Kannada', script: /\p{Script=Kannada}/u },
  or: { name: 'Odia', script: /\p{Script=Oriya}/u },
  as: { name: 'Assamese', script: bengali },
  ur: { name: 'Urdu', script: arabic },
  ne: { name: 'Nepali', script: devanagari },
  sa: { name: 'Sanskrit', script: devanagari },
  kok: { name: 'Konkani (Devanagari)', script: devanagari },
  mai: { name: 'Maithili', script: devanagari },
  doi: { name: 'Dogri (Devanagari)', script: devanagari },
  brx: { name: 'Bodo (Devanagari)', script: devanagari, unsupported: true },
  ks: { name: 'Kashmiri (Perso-Arabic)', script: arabic },
  sd: { name: 'Sindhi (Perso-Arabic)', script: arabic },
  mni: { name: 'Manipuri (Bengali script)', script: bengali },
  sat: { name: 'Santali (Ol Chiki script)', script: /\p{Script=Ol_Chiki}/u, unsupported: true },
};
