import { parseKbCitationUrl } from './knowledgeBase';

export interface CitationSource {
  id: number;
  title: string;
  url: string;
}

const SOURCE_LINE = /^[ \t]*(\d{1,3})\.[ \t]+\[([^\]]*)\]\((?:<([^>]*)>|([^)\s]+))\)[ \t]*$/gm;

const CITATION_MARKER = /\[(\d{1,3})\]/g;

export function parseCitationSources(markdown: string): CitationSource[] {
  const sources: CitationSource[] = [];
  const seen = new Set<number>();
  SOURCE_LINE.lastIndex = 0;
  let match = SOURCE_LINE.exec(markdown);
  while (match) {
    const id = Number.parseInt(match[1], 10);
    const url = (match[3] ?? match[4] ?? '').trim();
    if (url && !seen.has(id)) {
      seen.add(id);
      sources.push({ id, title: match[2].trim() || url, url });
    }
    match = SOURCE_LINE.exec(markdown);
  }
  return sources.sort((a, b) => a.id - b.id);
}

export function citationNumbersIn(text: string): number[] {
  const numbers: number[] = [];
  const seen = new Set<number>();
  CITATION_MARKER.lastIndex = 0;
  let match = CITATION_MARKER.exec(text);
  while (match) {
    const id = Number.parseInt(match[1], 10);
    if (!seen.has(id)) {
      seen.add(id);
      numbers.push(id);
    }
    match = CITATION_MARKER.exec(text);
  }
  return numbers;
}

export function resolveSelectionCitations(
  selected: string,
  block: string,
  sources: readonly CitationSource[],
): CitationSource[] {
  if (sources.length === 0) return [];
  const byId = new Map(sources.map((source) => [source.id, source]));
  const direct = citationNumbersIn(selected);
  const numbers = direct.length > 0 ? direct : citationNumbersIn(block);
  const resolved: CitationSource[] = [];
  for (const id of numbers) {
    const source = byId.get(id);
    if (source) resolved.push(source);
  }
  return resolved;
}

export function isCitationLabel(linkText: string): boolean {
  return /^\[?\d{1,3}\]?$/.test(linkText.replace(/\\(.)/g, '$1').trim());
}

export function mdLinkDestination(url: string): string {
  return `<${url.replace(/</g, '%3C').replace(/>/g, '%3E')}>`;
}

export function mdLinkLabel(title: string): string {
  return title.replace(/[[\]]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function formatSourcesSection(sources: readonly CitationSource[], heading: string): string {
  const list = sources.map((source) => `${source.id}. [${mdLinkLabel(source.title) || source.url}](${mdLinkDestination(source.url)})`);
  return `---\n\n**${heading}**\n\n${list.join('\n')}`;
}

function kbFileName(url: string): string | null {
  const parsed = parseKbCitationUrl(url);
  return parsed ? parsed.rel.slice(parsed.rel.lastIndexOf('/') + 1) : null;
}

export function citationHost(url: string): string {
  const file = kbFileName(url);
  if (file) return file;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const SECOND_LEVEL_SUFFIX = /^(?:com|co|org|net|gov|edu|ac|ne|or|go|gr|ed|lg|mil|idv|game|ebiz|club)$/;

export function citationSite(url: string): string {
  const file = kbFileName(url);
  if (file) return file;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return url;
  }
  if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return host;
  const labels = host.replace(/^(?:www|m)\./, '').split('.').filter(Boolean);
  if (labels.length < 2) return labels[0] ?? host;
  const last = labels[labels.length - 1];
  const second = labels[labels.length - 2];
  const suffixLabels = last.length === 2 && SECOND_LEVEL_SUFFIX.test(second) ? 2 : 1;
  return labels[Math.max(0, labels.length - suffixLabels - 1)];
}
