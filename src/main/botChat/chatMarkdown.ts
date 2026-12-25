import { Marked, Renderer, type Token } from 'marked';
import { promoteDisplayMath, promoteInlineMath } from '../../shared/inlineMathDelimiters';
import { flattenFootnotes } from '../../shared/markdownFootnotes';
import { htmlAsPlainText } from '../../shared/markdownHtmlWhitelist';
import { unfoldExpandableQuotes } from '../../shared/expandableQuote';
import { labelledCell } from '../../shared/tableCellText';
import { cjkStrong } from '../markdownCjkStrong';
import { mathTokenExtensions } from '../markdownMathTokens';
import { readableTex } from '../readableTex';

export interface ChatDialect {
  bold: (text: string) => string;
  italic: (text: string) => string;
  strike: (text: string) => string;
  code: (text: string) => string;
  link: (label: string, href: string) => string;
  escape: (text: string) => string;
  escapeCode?: (text: string) => string;
}

function codeBlock(text: string, lang: string, dialect: ChatDialect): string {
  const body = (dialect.escapeCode?.(text) ?? text).replace(/```/g, '`​``');
  return `\`\`\`${lang}\n${body}\n\`\`\`\n\n`;
}

const dialectMarked = new WeakMap<ChatDialect, Marked>();

function chatMarked(dialect: ChatDialect): Marked {
  const cached = dialectMarked.get(dialect);
  if (cached) return cached;
  const instance = new Marked({
    extensions: [...mathTokenExtensions({
      display: (tex) => {
        const text = readableTex(tex);
        return text === null ? codeBlock(tex.trim(), '', dialect) : `${dialect.escape(text)}\n\n`;
      },
      inline: (tex) => {
        const text = readableTex(tex);
        return text === null ? dialect.code(tex) : dialect.escape(text);
      },
    }), cjkStrong],
  });
  dialectMarked.set(dialect, instance);
  return instance;
}

function indentContinuation(text: string, marker: string): string {
  const [first = '', ...rest] = text.split('\n');
  return [`${marker}${first}`, ...rest.map((line) => (line ? `  ${line}` : line))].join('\n');
}

function quoted(text: string): string {
  return text.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n');
}

function linkAddress(href: string): string | null {
  return /^(?:https?:\/\/|mailto:)/i.test(href) ? href.replace(/[<>]/g, encodeURIComponent) : null;
}

export function renderChatMarkdown(markdown: string, dialect: ChatDialect): string {
  const source = unfoldExpandableQuotes((markdown ?? '').replace(/\r\n?/g, '\n'));
  const renderer = new Renderer();
  const inline = (tokens: Token[]): string => renderer.parser.parseInline(tokens);
  const block = (tokens: Token[]): string => renderer.parser.parse(tokens);

  renderer.strong = ({ tokens }) => dialect.bold(inline(tokens));
  renderer.em = ({ tokens }) => dialect.italic(inline(tokens));
  renderer.del = ({ raw }) => dialect.escape(raw);
  renderer.codespan = ({ text }) => dialect.code(text);
  renderer.text = (token) => ('tokens' in token && token.tokens?.length ? inline(token.tokens) : dialect.escape(token.text));
  renderer.link = ({ href, tokens, autolink }) => {
    const address = linkAddress(href);
    const label = inline(tokens).trim();
    if (address === null) return label || dialect.escape(href);
    return autolink || !label || label === href ? address : dialect.link(label, address);
  };
  renderer.image = ({ href, text }) => {
    const address = linkAddress(href);
    const label = dialect.escape(text.trim());
    if (address === null) return label || dialect.escape(href);
    return label ? dialect.link(label, address) : address;
  };
  renderer.br = () => '\n';
  renderer.html = ({ text, block: isBlock }) => {
    const plain = htmlAsPlainText(text);
    if (plain === null) return dialect.escape(text);
    if (!isBlock) return dialect.escape(plain);
    return plain.trim() ? `${dialect.escape(plain.trim())}\n\n` : '';
  };
  renderer.checkbox = () => '';

  renderer.heading = ({ tokens }) => `${dialect.bold(inline(tokens).trim())}\n\n`;
  renderer.paragraph = ({ tokens }) => `${inline(tokens)}\n\n`;
  renderer.code = ({ text, lang }) => codeBlock(text, lang ?? '', dialect);
  renderer.blockquote = ({ tokens }) => `${quoted(block(tokens).trim())}\n\n`;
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

  const parsed = chatMarked(dialect).parse(promoteInlineMath(promoteDisplayMath(flattenFootnotes(source))), {
    renderer,
    gfm: true,
    breaks: true,
    async: false,
  });
  const text = typeof parsed === 'string' ? parsed.replace(/\n{3,}/g, '\n\n').trim() : '';
  return text || source.trim();
}

const FENCE_LINE = /^```/;

function hardCut(text: string, max: number): number {
  const code = text.charCodeAt(max - 1);
  return code >= 0xd800 && code <= 0xdbff ? max - 1 : max;
}

export function splitChatMessage(text: string, max: number, format: 'markdown' | 'plain' = 'markdown'): string[] {
  const pieces: string[] = [];
  let rest = text.trim();
  let reopen = '';
  const budget = Math.max(max - 8, 16);
  while (rest) {
    const candidate = `${reopen}${rest}`;
    if (candidate.length <= max) {
      pieces.push(candidate);
      break;
    }
    const room = budget - reopen.length;
    const window = rest.slice(0, room);
    let cut = Math.max(window.lastIndexOf('\n\n'), -1);
    if (cut < room / 2) cut = window.lastIndexOf('\n');
    if (cut < room / 2) cut = window.lastIndexOf(' ');
    if (cut < room / 4) cut = hardCut(rest, room);
    const head = rest.slice(0, cut).trimEnd();
    rest = rest.slice(cut).replace(/^\s+/, '');
    if (format === 'plain') {
      pieces.push(head);
      continue;
    }
    const opened = `${reopen}${head}`;
    const fences = opened.split('\n').filter((line) => FENCE_LINE.test(line.trim()));
    const insideFence = fences.length % 2 === 1;
    pieces.push(insideFence ? `${opened}\n\`\`\`` : opened);
    reopen = insideFence ? `${fences[fences.length - 1]!.trim()}\n` : '';
  }
  return pieces.filter((piece) => piece.trim());
}
