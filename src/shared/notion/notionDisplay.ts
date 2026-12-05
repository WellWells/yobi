import { inlineCodeBalance, isPipeTable, splitNotionBlocks, type NotionBlock } from './notionBlocks';

export interface NotionDisplayLabels {
  unsupported: string;
}

const ATTR_LIST_RE = /\s*\{[a-z-]+="[^"]*"(?:\s+[a-z-]+="[^"]*")*\}\s*$/i;
const TAG_ONLY_LINE_RE = /^\s*<\/?[a-z][a-z_-]*(?:\s[^>]*)?\/?>\s*$/i;
const FENCE_RE = /^(`{3,}|~{3,})/;
const INLINE_MARKER_RE = /^\s*<(?:link-preview|mention|date)(?=[\s/>])/;
const CONTAINER_OPEN_RE = /^<([a-z][a-z0-9_-]*)(?=[\s>])[^\n]*>\s*$/;
const LIST_ITEM_RE = /^(?:[-*+] |\d+[.)] )/;
const MEDIA_TAGS = new Set(['image', 'pdf', 'file', 'audio', 'video', 'bookmark', 'embed']);
const ONE_LINE_BLOCK_TAGS = new Set(['toggle', 'quote', 'callout', 'p', 'h1', 'h2', 'h3', 'h4', 'li', 'todo', 'equation']);

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match ? match[1] ?? '' : null;
}

function isHttp(url: string | null): url is string {
  return Boolean(url && /^https?:\/\//i.test(url));
}

function link(text: string, url: string | null): string {
  const label = text.trim() || url || '';
  const target = isHttp(url) ? url.replace(/[()\s<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`) : '';
  return target ? `[${label.replace(/[[\]]/g, '\\$&')}](${target})` : label;
}

function codeSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '`') {
      i += 1;
      continue;
    }
    let run = 1;
    while (text[i + run] === '`') run += 1;
    const fence = '`'.repeat(run);
    let close = text.indexOf(fence, i + run);
    while (close >= 0 && text[close + run] === '`') close = text.indexOf(fence, close + run + 1);
    if (close < 0) {
      i += run;
      continue;
    }
    spans.push([i, close + run]);
    i = close + run;
  }
  return spans;
}

export function tidyEmphasis(text: string, delimiter: '**' | '~~'): string {
  const inCode = codeSpans(text);
  const positions: number[] = [];
  for (let at = text.indexOf(delimiter); at >= 0; at = text.indexOf(delimiter, at + delimiter.length)) {
    let slashes = 0;
    while (text[at - 1 - slashes] === '\\') slashes += 1;
    if (slashes % 2 === 1 || inCode.some(([start, end]) => at >= start && at < end)) continue;
    positions.push(at);
  }
  if (positions.length < 2) return text;
  const runs: Array<{ open: number; close: number; seams: number[] }> = [];
  for (let k = 0; k + 1 < positions.length; k += 2) {
    const open = positions[k]!;
    const close = positions[k + 1]!;
    const last = runs.at(-1);
    if (last && last.close + delimiter.length === open) {
      last.seams.push(last.close);
      last.close = close;
    } else {
      runs.push({ open, close, seams: [] });
    }
  }
  let out = '';
  let at = 0;
  for (const run of runs) {
    let inner = '';
    let from = run.open + delimiter.length;
    for (const seam of run.seams) {
      inner += text.slice(from, seam);
      from = seam + delimiter.length * 2;
    }
    inner += text.slice(from, run.close);
    const lead = /^\s*/.exec(inner)?.[0] ?? '';
    const trail = /\s*$/.exec(inner)?.[0] ?? '';
    const core = inner.slice(lead.length, inner.length - trail.length);
    out += text.slice(at, run.open) + lead + (core ? `${delimiter}${core}${delimiter}` : '') + trail;
    at = run.close + delimiter.length;
  }
  return out + text.slice(at);
}

export function plainNotionTitle(title: string): string {
  return notionInline(title)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][a-z0-9]*\b[^>]*>/gi, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|[^\\*])\*(?=\S)([^*]*?\S)\*(?!\*)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!~|<>$^])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const ENTITIES: Readonly<Record<string, string>> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#39;': "'" };

function codeSpan(content: string): string {
  const text = content.replace(/&(?:lt|gt|amp|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
  if (!text) return '';
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function styleTag(text: string, tag: string, delimiter: string): string {
  return text.replace(new RegExp(`(?<!\\\\)<${tag}>([\\s\\S]*?)</${tag}>`, 'g'), (_whole, inner: string) => {
    const lead = /^\s*/.exec(inner)?.[0] ?? '';
    const trail = /\s*$/.exec(inner)?.[0] ?? '';
    const core = inner.slice(lead.length, inner.length - trail.length);
    return core ? `${lead}${delimiter}${core}${delimiter}${trail}` : inner;
  });
}

function dateText(attrs: string, startTime: string, endTime: string): string {
  const start = attr(attrs, 'start') ?? '';
  const startAt = attr(attrs, startTime);
  const end = attr(attrs, 'end');
  const endAt = attr(attrs, endTime);
  const from = startAt ? `${start} ${startAt}` : start;
  const to = end ? (endAt ? `${end} ${endAt}` : end) : '';
  return to ? `${from} – ${to}` : from;
}

function mention(attrs: string, label: string | undefined): string {
  const url = attr(attrs, 'url') ?? '';
  if (/^(?:user|agent|group):\/\//.test(url)) return label ? `@${label}` : '@';
  return isHttp(url) ? link(label ?? '', url) : label ?? '';
}

function stripSpans(text: string): string {
  let out = text;
  for (let previous = ''; previous !== out;) {
    previous = out;
    out = out.replace(/<span\b[^>]*>((?:(?!<span\b)[\s\S])*?)<\/span>/g, '$1');
  }
  return out;
}

export function notionInline(text: string): string {
  const styled = styleTag(styleTag(styleTag(
    text.replace(/(?<!\\)<code>([\s\S]*?)<\/code>/g, (_whole, content: string) => codeSpan(content)),
    'b', '**'), 'i', '*'), 's', '~~');
  return stripSpans(tidyEmphasis(tidyEmphasis(styled, '**'), '~~'))
    .replace(/<br\s*\/?>/g, '<br>')
    .replace(/<date\b([^>]*?)\/>/g, (_whole, attrs: string) => dateText(attrs, 'start-time', 'end-time'))
    .replace(/<mention-date\b([^>]*)\/>/g, (_whole, attrs: string) => dateText(attrs, 'startTime', 'endTime'))
    .replace(/<mention(?=[\s/>])([^>]*?)(?:\/>|>([\s\S]*?)<\/mention>)/g, (_whole, attrs: string, label?: string) => mention(attrs, label))
    .replace(/<link-preview\b([^>]*?)\/>/g, (_whole, attrs: string) => link('', attr(attrs, 'url')))
    .replace(/<mention-(page|database|data-source)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mention-\1>)/g, (_whole, _kind, attrs: string, name?: string) =>
      link(name ?? '', attr(attrs, 'url')))
    .replace(/<mention-(user|agent)\b[^>]*?(?:\/>|>([\s\S]*?)<\/mention-\1>)/g, (_whole, _kind, name?: string) => (name ? `@${name}` : '@'))
    .replace(/\$`([^`]+)`\$/g, (_whole, math: string) => `$$${math}$$`)
    .replace(/\[\^(https?:\/\/[^\]\s]+)\]/g, (_whole, url: string) => ` ${link('↗', url)}`);
}

function stripAttrs(line: string): string {
  return line.replace(ATTR_LIST_RE, '');
}

function dedent(lines: readonly string[]): string[] {
  let fence: string | null = null;
  return lines.map((line) => {
    if (fence !== null) {
      if (line.trim().startsWith(fence) && /^[`~]+$/.test(line.trim())) {
        fence = null;
        return line.replace(/^\t/, '');
      }
      return line;
    }
    const opened = FENCE_RE.exec(line.replace(/^\t+/, ''));
    if (opened) fence = opened[1] ?? null;
    return line.replace(/^\t/, '');
  });
}

function listChildren(children: readonly string[]): string[] {
  let fence: { marker: string; indent: string } | null = null;
  return children.map((child) => {
    if (fence) {
      const trimmed = child.replace(/^[\t ]+/, '');
      if (trimmed.startsWith(fence.marker) && /^[`~]+\s*$/.test(trimmed)) {
        const indent = fence.indent;
        fence = null;
        return `${indent}${trimmed}`;
      }
      return child.startsWith(fence.indent) ? child : `${fence.indent}${child}`;
    }
    const lead = /^[\t ]*/.exec(child)?.[0] ?? '';
    const indent = lead.replace(/\t/g, '    ');
    const rest = child.slice(lead.length);
    const opened = FENCE_RE.exec(rest);
    if (opened) {
      fence = { marker: opened[1] ?? '```', indent };
      return `${indent}${rest}`;
    }
    return `${indent}${notionInline(stripAttrs(rest))}`;
  });
}

function spacedListChildren(children: readonly string[], labels: NotionDisplayLabels): string {
  const indent = Math.min(...children.filter((child) => child.trim()).map((child) => /^ */.exec(child)?.[0].length ?? 0));
  const pad = ' '.repeat(indent);
  const shown = notionToDisplay(children.map((child) => child.slice(Math.min(indent, /^ */.exec(child)?.[0].length ?? 0))).join('\n'), labels);
  if (!shown) return '';
  const nested = shown.split('\n').map((child) => (child ? `${pad}${child}` : '')).join('\n');
  const firstChild = children.find((child) => child.trim())?.trim() ?? '';
  return `${CONTAINER_OPEN_RE.test(firstChild) ? '\n\n' : '\n'}${nested}`;
}

function multiLineCode(text: string): string {
  const whole = /^<code>([\s\S]*)<\/code>$/.exec(text.trim());
  if (!whole || /<\/?code>/.test(whole[1] ?? '')) return notionInline(text);
  const code = (whole[1] ?? '').replace(/&(?:lt|gt|amp|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity);
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${code}\n${fence}`;
}

function convertTable(text: string): string {
  const rows = [...text.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((row) =>
    [...(row[1] ?? '').matchAll(/<(t[dh])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((cell) =>
      notionInline((cell[2] ?? '').trim()).replace(/\|/g, '\\|').replace(/\n/g, '<br>')));
  if (rows.length === 0) return '';
  const width = Math.max(...rows.map((row) => row.length));
  const pad = (row: string[]): string => `| ${[...row, ...Array<string>(width - row.length).fill('')].join(' | ')} |`;
  const headerRow = /\bheader-row="true"/.test(text.split('\n', 1)[0] ?? '');
  const header = headerRow ? rows[0]! : Array<string>(width).fill(' ');
  const body = headerRow ? rows.slice(1) : rows;
  return [pad(header), `|${' --- |'.repeat(width)}`, ...body.map(pad)].join('\n');
}

function quote(markdown: string): string {
  return markdown.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n');
}

function containerTag(text: string): string | null {
  const lines = text.split('\n');
  if (lines.length < 2) return null;
  const tag = CONTAINER_OPEN_RE.exec(lines[0] ?? '')?.[1];
  return tag && (lines.at(-1) ?? '').trim() === `</${tag}>` ? tag : null;
}

function mediaLink(kind: string, attrs: string, caption: string): string {
  const src = attr(attrs, 'source') ?? attr(attrs, 'src') ?? attr(attrs, 'url');
  const label = plainNotionTitle(caption) || (src && isHttp(src) ? src.split(/[?#]/, 1)[0]?.split('/').pop() : '') || kind;
  return isHttp(src) ? link(label, src) : `*${label}*`;
}

function listItem(marker: string, markdown: string): string {
  const pad = ' '.repeat(marker.length);
  return markdown.split('\n').map((line, index) => (index === 0 ? `${marker}${line}` : line ? `${pad}${line}` : '')).join('\n');
}

function titleAndChildren(body: string): { title: string; children: string } {
  const [title, ...children] = splitNotionBlocks(body);
  const titleText = title && title.kind !== 'empty' ? title.text : '';
  return { title: titleText, children: children.map((block) => block.text).join('\n\n') };
}

function convertContainer(block: NotionBlock, labels: NotionDisplayLabels): string {
  const lines = block.text.split('\n');
  const open = lines[0] ?? '';
  const tag = containerTag(block.text) ?? '';
  const inner = dedent(lines.slice(1, -1));
  const body = inner.join('\n');
  if (tag === 'toggle') {
    const { title, children } = titleAndChildren(body);
    const shown = notionToDisplay(children, labels);
    return `<details>\n<summary>${plainNotionTitle(title).replace(/[<>]/g, '')}</summary>${shown ? `\n\n${shown}` : ''}\n\n</details>`;
  }
  if (tag === 'quote') return quote(notionToDisplay(body, labels));
  if (/^h[1-4]$/.test(tag)) {
    const { title, children } = titleAndChildren(body);
    const shown = notionToDisplay(children, labels);
    return `${'#'.repeat(Number(tag.slice(1)))} ${notionInline(title)}${shown ? `\n\n${shown}` : ''}`;
  }
  if (tag === 'todo') return listItem(`- [${attr(open, 'checked') === 'true' ? 'x' : ' '}] `, notionToDisplay(body, labels));
  if (tag === 'li') return listItem('- ', notionToDisplay(body, labels));
  if (tag === 'ul' || tag === 'ol') {
    return splitNotionBlocks(body).map((item, index) => {
      const content = containerTag(item.text) === 'li' ? dedent(item.text.split('\n').slice(1, -1)).join('\n') : item.text;
      return listItem(tag === 'ol' ? `${index + 1}. ` : '- ', notionToDisplay(content, labels));
    }).join('\n');
  }
  if (tag === 'equation') return `$$\n${body}\n$$`;
  if (MEDIA_TAGS.has(tag)) return mediaLink(tag, open, body);
  if (tag === 'callout') {
    const icon = attr(open, 'icon');
    const body = notionToDisplay(inner.join('\n'), labels);
    const shownIcon = icon && !icon.startsWith('icons/') && !/^https?:/.test(icon) ? icon : '';
    if (!shownIcon) return quote(body);
    return quote(/^(?:#|[-*+] |\d+[.)] |>|```|~~~|\||\$\$|<)/.test(body) ? `${shownIcon}\n\n${body}` : `${shownIcon} ${body}`);
  }
  if (tag === 'details') {
    const summaryLine = inner.findIndex((line) => /^\s*<summary>/.test(line));
    const summary = summaryLine >= 0 ? (/<summary>([\s\S]*?)<\/summary>/.exec(inner[summaryLine] ?? '')?.[1] ?? '') : '';
    const children = inner.filter((_, index) => index !== summaryLine);
    return `<details>\n<summary>${plainNotionTitle(summary).replace(/[<>]/g, '')}</summary>\n\n${notionToDisplay(children.join('\n'), labels)}\n\n</details>`;
  }
  if (tag === 'table') return convertTable(block.text);
  return notionToDisplay(body, labels);
}

function convertLineBlock(block: NotionBlock, labels: NotionDisplayLabels): string {
  const [first = '', ...children] = block.text.split('\n');
  const head = stripAttrs(first);
  const single = /^<(page|database|folder)\b([^>]*)>([\s\S]*?)<\/\1>\s*$/.exec(head);
  if (single) return link(single[3] ?? '', attr(single[2] ?? '', 'url'));
  const media = /^<(image|audio|video|file|pdf|embed|bookmark)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)\s*$/.exec(head);
  if (media) return mediaLink(media[1] ?? '', media[2] ?? '', media[3] ?? '');
  const embed = /^<external_object_instance\b[^>]*>([\s\S]*?)<\/external_object_instance>\s*$/.exec(head);
  if (embed?.[1]?.trim()) return `*${plainNotionTitle(embed[1])}*`;
  if (/^<(?:unknown|custom-block|table_of_contents|table-of-contents|synced_block_reference|external_object_instance)\b/.test(head)) return `*${labels.unsupported}*`;
  const inline = /^<([a-z][a-z0-9_-]*)\b([^>]*)>([\s\S]*)<\/\1>\s*$/.exec(head);
  if (inline && children.length === 0 && ONE_LINE_BLOCK_TAGS.has(inline[1] ?? '')) {
    return convertContainer({ kind: block.kind, text: `<${inline[1]}${inline[2]}>\n${inline[3]}\n</${inline[1]}>` }, labels);
  }
  if (children.length === 0 && TAG_ONLY_LINE_RE.test(head) && !INLINE_MARKER_RE.test(head)) return '';

  if (children.length > 0 && !LIST_ITEM_RE.test(head) && block.text.split('\n').some((part) => inlineCodeBalance(part) > 0)) {
    return multiLineCode(block.text);
  }
  const line = notionInline(head);
  if (children.length === 0) return line;
  if (LIST_ITEM_RE.test(head) && children.every((child) => !child.trim() || child.startsWith(' '))) {
    return `${line}${spacedListChildren(children, labels)}`;
  }
  if (isPipeTable(block.text) || !children.every((child) => child.startsWith('\t'))) {
    if (block.kind === 'list') return [line, ...listChildren(children)].join('\n');
    return [line, ...children.map((child) => notionInline(child))].join('\n');
  }
  if (block.kind === 'list') return [line, ...listChildren(children)].join('\n');
  return `${line}\n\n${notionToDisplay(dedent(children).join('\n'), labels)}`;
}

function convertBlock(block: NotionBlock, labels: NotionDisplayLabels): string {
  if (block.kind === 'empty') return '';
  if (block.kind === 'code' || FENCE_RE.test(block.text) || block.text.startsWith('$$')) return block.text;
  if (containerTag(block.text)) return convertContainer(block, labels);
  return convertLineBlock(block, labels);
}

export function notionToDisplay(text: string, labels: NotionDisplayLabels): string {
  const blocks = splitNotionBlocks(text);
  let out = '';
  blocks.forEach((block, index) => {
    const shown = convertBlock(block, labels);
    if (!shown) return;
    if (out) out += block.kind === 'list' && blocks[index - 1]?.kind === 'list' ? '\n' : '\n\n';
    out += shown;
  });
  return out;
}
