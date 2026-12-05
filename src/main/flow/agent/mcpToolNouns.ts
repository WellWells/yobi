import type { McpTool } from '../../mcp/mcpTypes';

export const COVERS_MAX_NOUNS = 8;
export const COVERS_MAX_CHARS = 96;
const NOUN_MAX_CHARS = 20;

const VERBS = new Set([
  'list', 'get', 'search', 'find', 'create', 'add', 'update', 'edit', 'delete', 'remove', 'send', 'save',
  'read', 'set', 'fetch', 'query', 'lookup', 'look', 'retrieve', 'show', 'display', 'view', 'open', 'close',
  'reply', 'forward', 'rename', 'move', 'copy', 'duplicate', 'reorder', 'apply', 'empty', 'clear', 'mark',
  'write', 'post', 'put', 'patch', 'modify', 'insert', 'upsert', 'upload', 'download', 'archive', 'restore',
  'run', 'execute', 'start', 'stop', 'check', 'locate', 'inspect', 'describe', 'count', 'browse', 'make',
  'transition', 'convert', 'spawn', 'wait', 'share', 'invite', 'assign', 'link', 'sync',
]);

const BREAKS = new Set(['to', 'for', 'from', 'by', 'with', 'using', 'in', 'on', 'of', 'into', 'at', 'via', 'as', 'the', 'a', 'an', 'and', 'or']);

const FILLER = new Set(['id', 'ids', 'info', 'details', 'detail', 'metadata', 'meta', 'data', 'tool', 'tools', 'all', 'my', 'new', 'recent', 'latest']);

function splitWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !/^\d+$/.test(word));
}

function singular(word: string): string {
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(?:ses|xes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

function headNoun(name: string, ownName: ReadonlySet<string>): string | null {
  const words = splitWords(name).filter((word) => !VERBS.has(word) && !ownName.has(word));
  while (words.length > 0 && BREAKS.has(words[0])) words.shift();
  const cut = words.findIndex((word) => BREAKS.has(word));
  const head = cut === -1 ? words : words.slice(0, cut);
  while (head.length > 0 && FILLER.has(head[head.length - 1])) head.pop();
  const noun = head[head.length - 1];
  return noun && noun.length <= NOUN_MAX_CHARS ? noun : null;
}

export function toolNouns(tools: readonly McpTool[], serverName: string): string[] {
  const ownName = new Set(splitWords(serverName));
  const shown = new Map<string, string>();
  for (const tool of tools) {
    const noun = headNoun(tool.name, ownName);
    if (!noun) continue;
    const key = singular(noun);
    const seen = shown.get(key);
    if (seen === undefined || (seen === key && noun !== key)) shown.set(key, noun);
  }
  const nouns: string[] = [];
  let length = 0;
  for (const noun of shown.values()) {
    const cost = noun.length + (nouns.length > 0 ? 2 : 0);
    if (nouns.length >= COVERS_MAX_NOUNS || length + cost > COVERS_MAX_CHARS) break;
    nouns.push(noun);
    length += cost;
  }
  return nouns;
}
