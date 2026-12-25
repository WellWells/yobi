import { searchForm } from './kbTokens';

export interface KnowledgeBase {
  id: string;
  name: string;
  folder: string;
  aliases: string[];
}

export const KB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const KB_NAME_MAX = 40;
export const KB_ALIASES_MAX = 8;

function cleanName(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, KB_NAME_MAX) : '';
}

export function normalizeKnowledgeBases(raw: unknown): KnowledgeBase[] {
  if (!Array.isArray(raw)) return [];
  const out: KnowledgeBase[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<Record<keyof KnowledgeBase, unknown>>;
    const id = typeof obj.id === 'string' ? obj.id : '';
    const name = cleanName(obj.name);
    const folder = typeof obj.folder === 'string' ? obj.folder.trim() : '';
    if (!KB_ID_PATTERN.test(id) || ids.has(id) || !name || !folder) continue;
    ids.add(id);
    const aliases = Array.isArray(obj.aliases)
      ? [...new Set(obj.aliases.map(cleanName).filter((alias) => alias && alias !== name))].slice(0, KB_ALIASES_MAX)
      : [];
    out.push({ id, name, folder, aliases });
  }
  return out;
}

export const KB_CONNECTOR_PREFIX = 'kb:';

export function kbConnectorId(id: string): string {
  return `${KB_CONNECTOR_PREFIX}${id}`;
}

export function splitKnowledgeIds(ids: readonly string[] | undefined): { knowledge: string[]; servers: string[] } {
  const knowledge: string[] = [];
  const servers: string[] = [];
  for (const raw of ids ?? []) {
    const id = raw.trim();
    if (!id) continue;
    if (!id.startsWith(KB_CONNECTOR_PREFIX)) {
      servers.push(id);
      continue;
    }
    const kbId = id.slice(KB_CONNECTOR_PREFIX.length);
    if (KB_ID_PATTERN.test(kbId) && !knowledge.includes(kbId)) knowledge.push(kbId);
  }
  return { knowledge, servers };
}

export type KnowledgeFileScope = Readonly<Record<string, readonly string[]>>;

export const KB_FILE_SCOPE_MAX = 200;

export function readKnowledgeFileScope(raw: unknown, kbIds: readonly string[]): Record<string, string[]> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const scope: Record<string, string[]> = {};
  let count = 0;
  for (const [kbId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!kbIds.includes(kbId) || !Array.isArray(value)) continue;
    const files = [...new Set(value.filter((rel): rel is string => typeof rel === 'string' && rel.length > 0 && rel.length <= 1_024 && !rel.includes('\0')))]
      .slice(0, KB_FILE_SCOPE_MAX - count);
    if (files.length === 0) continue;
    scope[kbId] = files;
    count += files.length;
  }
  return count > 0 ? scope : undefined;
}

export const KB_CITATION_SCHEME = 'yobi-kb:';

export function kbCitationUrl(kbId: string, rel: string): string {
  return `${KB_CITATION_SCHEME}//${kbId}/${rel.split('/').map(encodeURIComponent).join('/')}`;
}

export function parseKbCitationUrl(url: string): { kbId: string; rel: string } | null {
  if (!url.startsWith(`${KB_CITATION_SCHEME}//`)) return null;
  const rest = url.slice(KB_CITATION_SCHEME.length + 2).split('#')[0];
  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const kbId = rest.slice(0, slash);
  if (!KB_ID_PATTERN.test(kbId)) return null;
  try {
    const rel = rest.slice(slash + 1).split('/').map(decodeURIComponent).join('/');
    if (!rel || rel.split('/').some((part) => !part || part === '.' || part === '..')) return null;
    return { kbId, rel };
  } catch {
    return null;
  }
}

const KB_MARKDOWN_LINK = /\[((?:\\.|[^\]\\])*)\]\(<?yobi-kb:\/\/[^)>\s]*>?\)/g;

export function withoutKbLinks(markdown: string): string {
  return markdown.replace(KB_MARKDOWN_LINK, (_match, label: string) => label.replace(/\\(.)/g, '$1'));
}

export function isKbCitationUrl(url: string): boolean {
  return parseKbCitationUrl(url) !== null;
}

export function nameForm(text: string): string {
  return searchForm(text.normalize('NFKC')).trim();
}

interface Named {
  name: string;
  aliases?: readonly string[];
}

const CLOSER_FORMS = [
  (text: string): string => text.normalize('NFKC').trim().toLowerCase(),
  (text: string): string => text.trim().toLowerCase(),
];

export function basesByName<T extends Named>(
  text: string,
  bases: readonly T[],
  matches: (text: string, name: string) => boolean,
  typed = text,
): T[] {
  const namesOf = (base: T): string[] => [base.name, ...(base.aliases ?? [])];
  let found = bases.flatMap(namesOf).filter((name) => matches(nameForm(text), nameForm(name)));
  for (const form of CLOSER_FORMS) {
    const closer = new Set(found.filter((name) => matches(form(typed), form(name))));
    const answered = new Set([...closer].map(nameForm));
    found = found.filter((name) => closer.has(name) || !answered.has(nameForm(name)));
  }
  return bases.filter((base) => namesOf(base).some((name) => found.includes(name)));
}

const LATIN_ONLY = /^[\p{Script=Latin}\p{N}\s_-]+$/u;

function mentions(text: string, name: string): boolean {
  if ([...name].length < 2) return false;
  if (!LATIN_ONLY.test(name)) return text.includes(name);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(text);
}

export function knowledgeBasesNamedIn(text: string, bases: readonly KnowledgeBase[]): string[] {
  return basesByName(text, bases, mentions).map((base) => base.id);
}
