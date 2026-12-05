import { Tokenizer } from 'marked';
import type { TokenizerObject } from 'marked';

const STOP_CHARS = '\\u3000-\\u303F\\uFF00-\\uFFEF\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}';
const STOP = new RegExp(`[${STOP_CHARS}]`, 'u');

export const BARE_URL_STOP_CHARS = STOP_CHARS;

export function bareUrlEnd(raw: string): number {
  return STOP.exec(raw)?.index ?? raw.length;
}

export const cjkBoundedUrls: TokenizerObject = {
  url(src) {
    const token = Tokenizer.prototype.url.call(this, src);
    if (!token) return false;
    const end = bareUrlEnd(token.raw);
    if (end === token.raw.length) return token;
    return Tokenizer.prototype.url.call(this, src.slice(0, end));
  },
};
