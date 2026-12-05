import { Marked, Renderer, type Token, type TokenizerExtension } from 'marked';
import { isCitationLabel } from '../../shared/citations';
import { promoteDisplayMath, promoteInlineMath } from '../../shared/inlineMathDelimiters';
import { flattenFootnotes } from '../../shared/markdownFootnotes';
import { htmlAsPlainText } from '../../shared/markdownHtmlWhitelist';
import { mathTokenExtensions } from '../markdownMathTokens';
import { readableTex } from '../readableTex';
import { LINE_TEXT_MAX } from '../../shared/botMessageLimits';
import { unfoldExpandableQuotes } from '../../shared/expandableQuote';
import { labelledCell } from '../../shared/tableCellText';

const LINE_TEXT_LIMIT = LINE_TEXT_MAX;
const LINE_REPLY_MAX = 4_800;

const CJK_LABEL = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const PUNCTUATION = /\p{P}/u;
const LAST_ASCII = 0x7f;

const LOOSE_STRONG = /^(\*{2,3})(?=[^\s*])((?:`[^`\n]*`|[^*`\n])+?)(?<=[^\s*])\1/;

function isCjkSide(char: string): boolean {
  if (CJK_LABEL.test(char)) return true;
  return PUNCTUATION.test(char) && (char.codePointAt(0) ?? 0) > LAST_ASCII;
}

const cjkStrong: TokenizerExtension = {
  name: 'cjkStrong',
  level: 'inline',
  start: (src) => {
    const index = src.indexOf('**');
    return index < 0 ? undefined : index;
  },
  tokenizer(src) {
    const match = LOOSE_STRONG.exec(src);
    if (!match) return undefined;
    const [raw, , text] = match;
    const edges = [text.charAt(0), text.charAt(text.length - 1), src.charAt(raw.length)];
    if (!edges.some(isCjkSide)) return undefined;
    return { type: 'strong', raw, text, tokens: this.lexer.inlineTokens(text) };
  },
};

function sliceWithoutSplittingSurrogates(text: string, max: number): string {
  if (text.length <= max) return text;
  const lastCode = text.charCodeAt(max - 1);
  const isHighSurrogate = lastCode >= 0xd800 && lastCode <= 0xdbff;
  return text.slice(0, isHighSurrogate ? max - 1 : max);
}

export function truncateLineText(text: string): string {
  if (text.length <= LINE_TEXT_LIMIT) return text;
  return `${sliceWithoutSplittingSurrogates(text, LINE_REPLY_MAX)}…`;
}

export function lineTextAbove(text: string, tail: string): string {
  const words = text.trim();
  const whole = [words, tail].filter(Boolean).join('\n\n');
  if (whole.length <= LINE_TEXT_LIMIT) return whole;
  return `${sliceWithoutSplittingSurrogates(words, Math.max(0, LINE_REPLY_MAX - tail.length))}…\n\n${tail}`;
}

const lineMarked = new Marked({
  extensions: [
    ...mathTokenExtensions({
      display: (tex) => `${readableTex(tex) ?? tex}\n\n`,
      inline: (tex) => readableTex(tex) ?? `$${tex}$`,
    }),
    cjkStrong,
  ],
});

function indentContinuation(text: string, marker: string): string {
  const [first = '', ...rest] = text.split('\n');
  return [`${marker}${first}`, ...rest.map((line) => (line ? `  ${line}` : line))].join('\n');
}

export function markdownToLineText(markdown: string): string {
  const source = (markdown ?? '').replace(/\r\n?/g, '\n');
  const prepared = promoteInlineMath(promoteDisplayMath(flattenFootnotes(source)));
  const renderer = new Renderer();
  const inline = (tokens: Token[]): string => renderer.parser.parseInline(tokens);
  const block = (tokens: Token[]): string => renderer.parser.parse(tokens);

  const writtenByWords = new Set<string>();
  lineMarked.walkTokens(lineMarked.lexer(prepared, { gfm: true, breaks: true }), (token) => {
    if (token.type === 'link' && !isCitationLabel(token.text)) writtenByWords.add(token.href);
  });
  const cited = new Set<string>();

  renderer.strong = ({ tokens }) => inline(tokens);
  renderer.em = ({ tokens }) => inline(tokens);
  renderer.del = ({ raw }) => raw;
  renderer.codespan = ({ text }) => text;
  renderer.text = (token) => ('tokens' in token && token.tokens?.length ? inline(token.tokens) : token.text);
  renderer.link = ({ href, tokens, autolink, text }) => {
    if (autolink) return text;
    const label = inline(tokens).trim();
    if (isCitationLabel(text)) {
      if (writtenByWords.has(href) || cited.has(href)) return label;
      cited.add(href);
    }
    return !label || label === href ? href : `${label} ${href}`;
  };
  renderer.image = ({ href, text }) => (text.trim() ? `${text.trim()} ${href}` : href);
  renderer.br = () => '\n';
  renderer.html = ({ text, block }) => {
    const plain = htmlAsPlainText(text);
    if (plain === null) return text;
    if (!block) return plain;
    return plain.trim() ? `${plain.trim()}\n\n` : '';
  };
  renderer.checkbox = () => '';

  renderer.heading = ({ tokens }) => `${inline(tokens).trim()}\n\n`;
  renderer.paragraph = ({ tokens }) => `${inline(tokens)}\n\n`;
  renderer.code = ({ text }) => `${text}\n\n`;
  renderer.blockquote = ({ tokens }) => `${block(tokens).trim()}\n\n`;
  renderer.hr = () => '\n';
  renderer.list = ({ items, ordered, start }) => {
    const first = typeof start === 'number' ? start : 1;
    const lines = items.map((item, index) => {
      const body = item.tokens
        .map((token) => block([token]).trim())
        .filter(Boolean)
        .join('\n');
      const marker = item.task ? (item.checked ? '☑ ' : '☐ ') : ordered ? `${first + index}. ` : '• ';
      return indentContinuation(body, marker);
    });
    return `${lines.join('\n')}\n\n`;
  };
  renderer.table = ({ header, rows }) => {
    const labels = header.map((cell) => inline(cell.tokens).trim());
    const lines = rows.length > 0
      ? rows.map((row) => row
        .map((cell, index) => labelledCell(labels[index] ?? '', inline(cell.tokens).trim()))
        .filter(Boolean)
        .join(' · '))
      : [labels.filter(Boolean).join(' · ')];
    return `${lines.filter(Boolean).join('\n')}\n\n`;
  };

  const parsed = lineMarked.parse(prepared, {
    renderer,
    gfm: true,
    breaks: true,
    async: false,
  });
  const plain = typeof parsed === 'string' ? parsed.replace(/\n{3,}/g, '\n\n').trim() : '';
  return plain || source.trim();
}

export function formatLineText(text: string): string {
  return truncateLineText(markdownToLineText(text));
}

export function verbatimLineText(text: string): string | null {
  const shown = unfoldExpandableQuotes(text);
  return shown.length <= LINE_TEXT_LIMIT ? shown : null;
}

export function formatLineReply(text: string, emptyFallback: string): string {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return emptyFallback;
  return formatLineText(trimmed);
}
