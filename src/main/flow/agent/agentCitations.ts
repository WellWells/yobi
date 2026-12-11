import { citationHost, formatSourcesSection, mdLinkDestination } from '../../../shared/citations';
import type { CitationSource } from '../../../shared/citations';

const LINKED_MARKER = /\[\\\[(\d{1,3})\\\]\]\(<([^>]*)>\)/g;
const ANSWER_MARKER = /\[\\\[(\d{1,3})\\\]\]\(<[^>]*>\)|\[(\d{1,3})\](?!\()/g;
const CODE_SPAN = /(```[\s\S]*?```|`[^`\n]*`)/g;
const COPIED_SOURCES_LINE = /\n*^[ \t]*SOURCES:[ \t]*(?:\[\d{1,3}\][^\n]*|(?:\n[ \t]*(?:[-*][ \t]+)?\[\d{1,3}\][^\n]*)+)$/gm;
const NUMBERED_ITEM = /^[ \t]*(?:[-*+•][ \t]+)?(?:\[(\d{1,3})\]|(\d{1,3})[.)、])[ \t]*(.*?)[ \t]*$/;
const LIST_LINE = /^[ \t]*(?:[-*+•][ \t]|\[\d{1,3}\]|\d{1,3}[.)、])/;
const THEMATIC_BREAK = /^[ \t]*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const SENTENCE_END = /[.。!！?？]$/;
const HEADING_MAX = 30;
const LINE_ADDRESS = /[(<（]*(https?:\/\/[^\s<>()（）]+)[)>）]*/g;
const TITLE_MIN = 4;

export interface ResearchSource {
  title: string;
  link: string;
}

export interface AbsorbedResearch {
  text: string;
  cited: CitationSource[];
}

export interface CitationPool {
  absorb(answer: string, sources: readonly ResearchSource[]): AbsorbedResearch;
  get(id: number): CitationSource | undefined;
  readonly size: number;
}

function decodeDestination(url: string): string {
  return url.replace(/%3C/g, '<').replace(/%3E/g, '>');
}

export function createCitationPool(): CitationPool {
  const byUrl = new Map<string, CitationSource>();
  const byId = new Map<number, CitationSource>();
  return {
    absorb(answer, sources) {
      const titles = new Map(sources.map((source) => [source.link, source.title]));
      const cited: CitationSource[] = [];
      const text = answer.replace(LINKED_MARKER, (_match, _local: string, destination: string) => {
        const url = decodeDestination(destination);
        let source = byUrl.get(url);
        if (!source) {
          source = { id: byId.size + 1, title: titles.get(url)?.trim() || citationHost(url), url };
          byUrl.set(url, source);
          byId.set(source.id, source);
        }
        if (!cited.includes(source)) cited.push(source);
        return `[${source.id}]`;
      });
      return { text, cited };
    },
    get: (id) => byId.get(id),
    get size() {
      return byId.size;
    },
  };
}

function titleKey(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
}

function namedSource(line: string, pool: CitationPool): CitationSource | undefined {
  const item = NUMBERED_ITEM.exec(line);
  if (!item || /\[\d{1,3}\]/.test(item[3])) return undefined;
  const source = pool.get(Number(item[1] ?? item[2]));
  if (!source) return undefined;
  const onItsSite = [...item[3].matchAll(LINE_ADDRESS)].some(([, url]) => URL.canParse(url) && citationHost(url) === citationHost(source.url));
  if (item[1] !== undefined && onItsSite) return source;
  const said = titleKey(item[3].replace(LINE_ADDRESS, ''));
  const title = titleKey(source.title);
  const [shorter, longer] = said.length <= title.length ? [said, title] : [title, said];
  if (shorter.length < TITLE_MIN) return said !== '' && said === title ? source : undefined;
  if (!longer.includes(shorter)) return undefined;
  return item[1] !== undefined || shorter.length * 2 >= longer.length ? source : undefined;
}

function copiedSources(prose: string, pool: CitationPool): CitationSource[] {
  return [...prose.matchAll(COPIED_SOURCES_LINE)]
    .flatMap(([line]) => [...line.matchAll(/\[(\d{1,3})\]/g)].flatMap(([, id]) => pool.get(Number(id)) ?? []));
}

function isListHeading(line: string): boolean {
  const label = line.trim().replace(/^#{1,6}[ \t]+/, '').replace(/^[*_]+|[*_]+$/g, '').trim();
  return label.length > 0 && label.length <= HEADING_MAX && !LIST_LINE.test(line) && !line.includes('|')
    && !/\[\d{1,3}\]/.test(label) && !SENTENCE_END.test(label);
}

interface PrunedProse {
  text: string;
  named: CitationSource[];
}

function dropWrittenSourceLists(prose: string, pool: CitationPool): PrunedProse {
  const lines = prose.split('\n');
  const drop = new Set<number>();
  const named: CitationSource[] = [];
  const dropBlanksAbove = (index: number): number => {
    let above = index - 1;
    while (above >= 0 && !lines[above].trim()) drop.add(above--);
    return above;
  };
  for (let start = 0; start < lines.length; start++) {
    if (!LIST_LINE.test(lines[start])) continue;
    let end = start;
    while (end < lines.length && LIST_LINE.test(lines[end])) end++;
    const sources = lines.slice(start, end).map((line) => namedSource(line, pool));
    if (sources.every((source): source is CitationSource => source !== undefined) && !citesRun(lines.slice(end).join('\n'), pool)) {
      named.push(...sources);
      for (let index = start; index < end; index++) drop.add(index);
      let above = dropBlanksAbove(start);
      if (above >= 0 && isListHeading(lines[above])) {
        drop.add(above);
        above = dropBlanksAbove(above);
        if (above >= 0 && THEMATIC_BREAK.test(lines[above])) {
          drop.add(above);
          dropBlanksAbove(above);
        }
      }
    }
    start = end - 1;
  }
  return { text: drop.size === 0 ? prose : lines.filter((_line, index) => !drop.has(index)).join('\n'), named };
}

function citesRun(prose: string, pool: CitationPool): boolean {
  return [...prose.matchAll(ANSWER_MARKER)].some((match) => pool.get(Number(match[1] ?? match[2])));
}

export interface RelinkedAnswer {
  text: string;
  sources: CitationSource[];
}

export function relinkCitations(answer: string, pool: CitationPool): RelinkedAnswer {
  if (pool.size === 0) return { text: answer, sources: [] };
  const shown = new Map<number, CitationSource>();
  const show = (source: CitationSource): CitationSource => {
    const entry = shown.get(source.id) ?? { ...source, id: shown.size + 1 };
    shown.set(source.id, entry);
    return entry;
  };
  const relink = (prose: string): string => prose.replace(ANSWER_MARKER, (match, linked: string | undefined, plain: string | undefined) => {
    const source = pool.get(Number(linked ?? plain));
    if (!source) return match;
    const entry = show(source);
    return `[\\[${entry.id}\\]](${mdLinkDestination(entry.url)})`;
  });
  const inProse = (parts: readonly string[], edit: (part: string) => string): string[] =>
    parts.map((part, index) => (index % 2 === 1 ? part : edit(part)));
  const split = answer.split(CODE_SPAN);
  const copied = split.flatMap((part, index) => (index % 2 === 1 ? [] : copiedSources(part, pool)));
  const parts = inProse(split, (part) => part.replace(COPIED_SOURCES_LINE, ''));
  const written: CitationSource[] = [];
  const pruned = inProse(parts, (part) => {
    const { text, named } = dropWrittenSourceLists(part, pool);
    written.push(...named);
    return text;
  });
  const listIsAll = pruned.join('').trim() === '';
  const text = inProse(listIsAll ? parts : pruned, relink).join('');
  if (shown.size === 0) for (const source of [...copied, ...(listIsAll ? [] : written)]) show(source);
  return { text, sources: [...shown.values()] };
}

export function withSourcesSection(answer: string, sources: readonly CitationSource[] | undefined, heading: string): string {
  return !sources?.length ? answer : `${answer.trimEnd()}\n\n${formatSourcesSection(sources, heading)}`;
}

export function sourcesLine(cited: readonly CitationSource[]): string {
  if (cited.length === 0) return '';
  const titled = cited.map((source) => {
    const title = source.title.length > 80 ? `${source.title.slice(0, 80)}…` : source.title;
    return `[${source.id}] ${title}`;
  });
  return `SOURCES: ${titled.join(' · ')}`;
}
