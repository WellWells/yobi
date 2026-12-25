import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { Marked } from 'marked';
import { cjkStrong } from '../../markdownCjkStrong';

const SITE = 'https://hackmd.io/';
const NOT_TEXT = 'script, style, noscript, iframe, object, embed, svg, template';
const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, hr, details, summary, center, dl, dt, dd';
const INVISIBLE = new RegExp('[\\u200b\\u200e\\u200f\\u202a-\\u202e\\ufeff]', 'g');
const CODE_MARK = /(\d+)/g;

const EMBEDS: Readonly<Record<string, (value: string) => string>> = {
  youtube: (id) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
  vimeo: (id) => `https://vimeo.com/${encodeURIComponent(id)}`,
  gist: (id) => `https://gist.github.com/${id.split('/').map(encodeURIComponent).join('/')}`,
  pdf: (url) => (/^https?:\/\//i.test(url) ? url : ''),
};

export interface NoteHeader {
  title: string;
  tags: string[];
}

export function splitFrontMatter(markdown: string): { header: NoteHeader; body: string } {
  const text = markdown.replace(/\r\n?/g, '\n');
  const found = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!found) return { header: { title: '', tags: [] }, body: text };
  const yaml = found[1];
  const unquote = (value: string): string => value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  const title = unquote(/^title:[ \t]*(.+)$/m.exec(yaml)?.[1] ?? '');
  const inline = /^tags:[ \t]*(.+)$/m.exec(yaml)?.[1];
  const listed = /^tags:[ \t]*\n((?:[ \t]*-[ \t]*.+\n?)+)/m.exec(yaml)?.[1];
  const raw = inline ? inline.replace(/^\[|\]$/g, '').split(',') : (listed ?? '').split('\n').map((line) => line.replace(/^[ \t]*-[ \t]*/, ''));
  return { header: { title, tags: raw.map(unquote).filter(Boolean) }, body: text.slice(found[0].length) };
}

function tagLines(body: string): { tags: string[]; body: string } {
  const tags: string[] = [];
  const rest = body.replace(/^#{1,6}[ \t]+tags:[ \t]*(.*)$/gim, (_, list: string) => {
    tags.push(...[...list.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean));
    return '';
  });
  return { tags, body: rest };
}

function withoutHackmdSyntax(body: string): string {
  return body.split(/(^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~)[ \t]*$)/m).map((part, index) => {
    if (index % 2 === 1) return part;
    return part
      .replace(/^[ \t]*\[TOC\][ \t]*$/gim, '')
      .replace(/^[ \t]*:::.*$/gm, '')
      .replace(/\{%[ \t]*([a-z]+)[ \t]+([^%\s]+)[^%]*%\}/gi, (_, name: string, value: string) => EMBEDS[name.toLowerCase()]?.(value) ?? '')
      .replace(/\[(?:color|name|time)=[^\]\n]*\]/gi, '')
      .replace(/==(?=\S)([^=\n]+?)==/g, '$1');
  }).join('');
}

function linkText(words: string, href: string): string {
  const text = words.trim();
  if (!text) return '';
  if (!href || href.startsWith('#')) return text;
  let target = '';
  try {
    const url = new URL(href, SITE);
    if (url.protocol === 'https:' || url.protocol === 'http:') target = url.toString();
  } catch {
  }
  if (!target || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return text;
  return `${text} (${target}) `;
}

function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .replace(INVISIBLE, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pictures($: CheerioAPI, root: Element): string[] {
  return $(root).find('img').toArray().flatMap((img) => {
    const src = ($(img).attr('src') ?? '').trim();
    if (!src) return [];
    try {
      return [new URL(src, SITE).toString()];
    } catch {
      return [];
    }
  });
}

function renderedText($: CheerioAPI, root: Element): string {
  const body = $(root);
  body.find(NOT_TEXT).remove();
  body.find('img').remove();
  body.find('ul, ol, table, thead, tbody, tr').contents().filter((_, node) => node.type === 'text' && !$(node).text().trim()).remove();
  const code: string[] = [];
  body.find('pre').each((_, el) => {
    code.push($(el).text().replace(/\n+$/, ''));
    $(el).replaceWith(`<p>${code.length - 1}</p>`);
  });
  body.find('*').contents().each((_, node) => {
    if (node.type === 'text') node.data = node.data.replace(/[ \t]*\n[ \t]*/g, ' ');
  });
  body.find('a').each((_, el) => {
    const link = $(el);
    link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
  });
  body.find('br').replaceWith('\n');
  body.find('li > ul, li > ol').before('\n');
  body.find('li').each((_, el) => {
    const item = $(el);
    const numbered = item.parent().is('ol');
    const start = Number(item.parent().attr('start') ?? 1);
    item.prepend(numbered ? `${(Number.isFinite(start) ? start : 1) + item.index()}. ` : '- ');
    if (!item.contents().last().is('ul, ol')) item.append('\n');
  });
  body.find('th, td').each((_, el) => {
    if ($(el).next('th, td').length > 0) $(el).append(' | ');
  });
  body.find('tr').append('\n');
  body.find(BLOCKS).append('\n\n');
  return tidy(body.text()).replace(CODE_MARK, (_, index: string) => code[Number(index)] ?? '');
}

export interface NoteText {
  header: NoteHeader;
  text: string;
  pictures: string[];
}

export function noteText(markdown: string, hardBreaks: boolean): NoteText {
  const { header, body } = splitFrontMatter(markdown);
  const legacy = tagLines(body);
  const html = new Marked({ gfm: true, breaks: hardBreaks, extensions: [cjkStrong] }).parse(withoutHackmdSyntax(legacy.body), { async: false });
  const $ = load(`<body>${html}</body>`);
  const root = $('body').get(0);
  if (!root) return { header, text: '', pictures: [] };
  const found = pictures($, root);
  return {
    header: { title: header.title, tags: [...new Set([...header.tags, ...legacy.tags])] },
    text: renderedText($, root),
    pictures: [...new Set(found)],
  };
}
