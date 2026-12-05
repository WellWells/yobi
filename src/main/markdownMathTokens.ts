import type { TokenizerAndRendererExtension } from 'marked';

const DISPLAY_MATH = /^ {0,3}\$\$[ \t]*\n([\s\S]*?)\n {0,3}\$\$[ \t]*(?:\n+|$)/;
const DISPLAY_MATH_START = /\n {0,3}\$\$[ \t]*\n/;
const INLINE_MATH = /^\$\$([^$]+?)\$\$/;

export interface MathMarkup {
  display: (tex: string) => string;
  inline: (tex: string) => string;
}

export function mathTokenExtensions(markup: MathMarkup): TokenizerAndRendererExtension[] {
  const displayMath: TokenizerAndRendererExtension = {
    name: 'displayMath',
    level: 'block',
    start: (src) => {
      const match = DISPLAY_MATH_START.exec(src);
      return match ? match.index + 1 : undefined;
    },
    tokenizer: (src) => {
      const match = DISPLAY_MATH.exec(src);
      return match ? { type: 'displayMath', raw: match[0], text: match[1] } : undefined;
    },
    renderer: (token) => markup.display(String(token.text)),
  };

  const inlineMath: TokenizerAndRendererExtension = {
    name: 'inlineMath',
    level: 'inline',
    start: (src) => {
      const index = src.indexOf('$$');
      return index < 0 ? undefined : index;
    },
    tokenizer: (src) => {
      const match = INLINE_MATH.exec(src);
      return match ? { type: 'inlineMath', raw: match[0], text: match[1].trim() } : undefined;
    },
    renderer: (token) => markup.inline(String(token.text)),
  };

  return [displayMath, inlineMath];
}
