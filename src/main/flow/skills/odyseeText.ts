import { decodeHtmlEntities } from '../../htmlEntities';
import { odyseeWebUrl } from '../../../shared/linkSites/odyseeLinks';

/*
 * Odysee's descriptions, articles and comments are Markdown, with HTML let through and links of its
 * own (`lbry://…`). A post's text here is plain: it is escaped on its way to a chat. Anyone can
 * publish a megabyte of it, so no pattern may start over from every character of a long run.
 */

/** What is already as it should read stands as a numbered token (private-use characters around it) while the marks are taken out. */
const OPEN = String.fromCharCode(0xe000);
const CLOSE = String.fromCharCode(0xe001);
const TOKEN = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g');
const TOKEN_MARKS = new RegExp(`[${OPEN}${CLOSE}]`, 'g');

/** `(target "title")`, one level of parentheses inside the target. */
const TARGET = String.raw`\(\s{0,8}<?([^\s()<>]*(?:\([^\s()]*\)[^\s()<>]*)*)>?(?:\s{1,8}["'][^)\n]{0,300}["'])?\s{0,8}\)`;
const IMAGE = new RegExp(String.raw`!\[[^[\]]*\]${TARGET}`, 'g');
const LINK = new RegExp(String.raw`\[((?:[^[\]]|\[[^[\]]*\])*)\]${TARGET}`, 'g');

function proseText(markdown: string): string {
  const kept: string[] = [];
  const keep = (text: string): string => `${OPEN}${kept.push(text) - 1}${CLOSE}`;
  const restore = (text: string): string => text.replace(TOKEN, (_whole, index: string) => restore(kept[Number(index)] ?? ''));
  const keepUrl = (url: string): string => keep(decodeHtmlEntities(url));

  /** A link's target: a web address as it is, a claim address as the site's link; "" for any other. */
  const targetOf = (raw: string): string => (/^https?:\/\//i.test(raw) ? raw : odyseeWebUrl(restore(raw)) ?? '');
  const linkText = (label: string, raw: string): string => {
    const target = targetOf(raw);
    if (!target) return label;
    return label.trim() && restore(label.trim()) !== restore(target) ? `${label} (${keepUrl(target)})` : keepUrl(target);
  };

  const text = markdown
    .replace(/(`{1,2})(?!`)([^`\n]+)\1(?!`)/g, (_whole, _marks, code: string) => keep(code))
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, (_whole, mark: string) => keep(mark))
    .replace(IMAGE, '')
    .replace(LINK, (_whole, label: string, target: string) => linkText(label, target))
    .replace(/<(https?:\/\/[^\s<>]+)>/gi, (_whole, url: string) => keepUrl(url))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|li)>/gi, '\n')
    .replace(/<!--(?:(?!<!--)[\s\S])*?-->|<\/?[a-z][^<>]*>/gi, '')
    .replace(/^ {0,3}#{1,6}[ \t]+([^\n]*)$/gm, (_whole, title: string) => title.trim().replace(/(?:^|[ \t])#+$/, '').trimEnd())
    // A web address keeps its own underscores; marks at its end may close an emphasis around it.
    .replace(/https?:\/\/(?:(?!\*\*|~~)\S)+/gi, (url) => {
      const marks = /[*_]*$/.exec(url)?.[0] ?? '';
      return `${keepUrl(marks ? url.slice(0, -marks.length) : url)}${marks}`;
    })
    .replace(/\*\*(?=\S)((?:(?!\*\*)[^\n])+?)(?<=\S)\*\*/g, '$1')
    .replace(/~~(?=\S)((?:(?!~~)[^\n])+?)(?<=\S)~~/g, '$1')
    .replace(/(?<![\p{L}\p{N}_])__(?=\S)((?:(?!__)[^\n])+?)(?<=\S)__(?![\p{L}\p{N}_])/gu, '$1')
    .replace(/(?<![\w*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\w*])/g, '$1')
    .replace(/(?<![\p{L}\p{N}_])_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu, '$1');
  return restore(decodeHtmlEntities(text));
}

/** Markdown as the plain text it shows: links as "words (address)", pictures, players and marks taken out, code kept as written. */
export function odyseeText(markdown: string): string {
  const parts = markdown.replace(TOKEN_MARKS, '').replace(/\r\n?/g, '\n').split(/^[ \t]*(?:```[^`\n]*|~~~[^\n]*)$/m);
  // Between the first pair of fences, and every other one after it, is code.
  const text = parts.map((part, index) => (index % 2 === 1 ? part : proseText(part))).join('');
  return text.split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
