export const SUBTITLE_LANGUAGE_TOKENS: ReadonlySet<string> = new Set([
  'en', 'eng', 'zh', 'chi', 'zho', 'chs', 'cht', 'cn', 'tw', 'hk',
  'ja', 'jpn', 'jp', 'ko', 'kor', 'kr',
  'fr', 'fre', 'fra', 'de', 'ger', 'deu', 'es', 'spa', 'pt', 'por', 'it', 'ita', 'ru', 'rus',
  'ar', 'ara', 'th', 'tha', 'vi', 'vie', 'id', 'ind', 'ms', 'may', 'msa', 'hi', 'hin', 'tr', 'tur',
  'pl', 'pol', 'nl', 'dut', 'nld', 'sv', 'swe', 'no', 'nor', 'nb', 'da', 'dan', 'fi', 'fin',
  'he', 'heb', 'el', 'gre', 'ell', 'cs', 'cze', 'ces', 'hu', 'hun', 'ro', 'rum', 'ron', 'uk', 'ukr',
  'tl', 'fil',
  'english', 'chinese', 'japanese', 'korean',
]);

export const SUBTITLE_FLAG_TOKENS: ReadonlySet<string> = new Set([
  'forced', 'sdh', 'hi', 'cc', 'default', 'signs', 'songs', 'full',
]);

const SUBTAG = /^(?:[a-z]{2}|\d{3}|[a-z]{4})$/;

export function isLanguageTag(tag: string): boolean {
  const [primary, ...subs] = tag.toLowerCase().split('-');
  if (!primary || !SUBTITLE_LANGUAGE_TOKENS.has(primary)) return false;
  return subs.every((sub) => SUBTAG.test(sub));
}
