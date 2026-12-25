import type { Token, TokenizerExtension } from 'marked';

const CJK_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const PUNCTUATION = /\p{P}/u;
const LAST_ASCII = 0x7f;

const LINK = /\[[^\]\n]*\]\((?:[^()\n]|\([^()\n]*\))*\)|<(?:[a-z][a-z\d+.-]{1,31}:|[^\s<>@]+@)[^\s<>]*>/iy;

const runAt = (src: string, at: number, char: string): number => {
  let end = at;
  while (src[end] === char) end += 1;
  return end - at;
};

function pastCode(src: string, at: number, lineEnd: number): number {
  const ticks = runAt(src, at, '`');
  for (let i = at + ticks; i < lineEnd;) {
    const run = runAt(src, i, '`');
    if (run === ticks) return i + run;
    i += run || 1;
  }
  return at + ticks;
}

function looseStrong(src: string): { raw: string; marks: number; text: string } | null {
  const marks = runAt(src, 0, '*');
  if (marks < 2 || marks > 3 || !src[marks] || /\s/.test(src[marks])) return null;
  const newline = src.indexOf('\n');
  const lineEnd = newline < 0 ? src.length : newline;
  let at = marks;
  while (at < lineEnd) {
    const char = src[at];
    if (char === '*') {
      if (runAt(src, at, '*') < marks || /\s/.test(src[at - 1])) return null;
      return { raw: src.slice(0, at + marks), marks, text: src.slice(marks, at) };
    }
    if (char === '\\') at += 2;
    else if (char === '`') at = pastCode(src, at, lineEnd);
    else {
      LINK.lastIndex = at;
      at += (char === '[' || char === '<') && LINK.test(src) ? LINK.lastIndex - at : 1;
    }
  }
  return null;
}

function isCjkSide(char: string): boolean {
  if (CJK_LETTER.test(char)) return true;
  return PUNCTUATION.test(char) && (char.codePointAt(0) ?? 0) > LAST_ASCII;
}

export const cjkStrong: TokenizerExtension = {
  name: 'cjkStrong',
  level: 'inline',
  start: (src) => {
    const index = src.indexOf('**');
    return index < 0 ? undefined : index;
  },
  tokenizer(src) {
    const found = looseStrong(src);
    if (!found) return undefined;
    const { raw, marks, text } = found;
    const edges = [text.charAt(0), text.charAt(text.length - 1), src.charAt(raw.length)];
    if (!edges.some(isCjkSide)) return undefined;
    const inner = this.lexer.inlineTokens(text);
    const tokens: Token[] = marks === 3 ? [{ type: 'em', raw: `*${text}*`, text, tokens: inner }] : inner;
    return { type: 'strong', raw, text, tokens };
  },
};
