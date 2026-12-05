import { cleanRecap } from './recap';
import { maskSecrets } from './secretMask';

export const AGENT_HELP_TOOL = 'tool_help';

export const UNSEEN_CHARACTER = /[\p{Cf}\p{Zl}\p{Zp}\p{Cc}]/gu;

export function withoutUnseen(text: string): string {
  return text.replace(UNSEEN_CHARACTER, (char) => (char === '\n' || char === '\r' || char === '\t' ? ' ' : ''));
}

export const IDENTIFIER = /[a-z0-9]_[a-z0-9]|\bmcp:/i;

export const NON_LATIN_LETTER = /(?!\p{Script=Latin})\p{L}/u;

const PLAIN_WORD = /^[a-z]+$/;

export function namesToolId(line: string, tool: string): boolean {
  if (!tool) return false;
  if (NON_LATIN_LETTER.test(line)) return line.toLowerCase().split(/[^a-z0-9_-]+/).includes(tool.toLowerCase());
  return !PLAIN_WORD.test(tool) && line.split(/[^A-Za-z0-9_-]+/).includes(tool);
}

const WIDE_DOT = /[。．｡]/g;
const WEB_ADDRESS = /https?:|www\.|\b\d{1,3}(?:\.\d{1,3}){3}\b|[\p{L}\p{N}-]+\.[a-z]{2,}\b/iu;
const NON_LATIN_HOST = /[\p{L}\p{N}-]+\.\p{L}{2,}/u;

export function holdsWebAddress(line: string): boolean {
  return WEB_ADDRESS.test(line.replace(WIDE_DOT, '.')) || NON_LATIN_HOST.test(line);
}

export function readableToolId(id: string): string {
  const words = id
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.:/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return words ? `${words[0].toUpperCase()}${words.slice(1)}` : id;
}

const STEP_PARAM_MAX = 60;
const STEP_PARAM_SCAN = STEP_PARAM_MAX * 8;

function pathTail(value: string): string {
  return value.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
}

function urlHost(value: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`).hostname;
  } catch {
    return '';
  }
}

const OPAQUE_ID = /^(?=.*\d)[a-z0-9_-]{24,}$/i;

function asWritten(value: string): string {
  return OPAQUE_ID.test(value) ? '' : maskSecrets(value, false);
}

function asProse(value: string): string {
  return holdsWebAddress(value) ? '' : asWritten(value);
}

const STEP_PARAMS: readonly (readonly [string, (value: string) => string])[] = [
  ['query', asProse],
  ['location', asProse],
  ['symbol', asWritten],
  ['url', urlHost],
  ['path', pathTail],
  ['directory', pathTail],
  ['board', asProse],
  ['to', asWritten],
  ['skill', asWritten],
];

function stepFields(tool: string, config: Record<string, string>): Record<string, unknown> {
  if (!tool.startsWith('mcp:')) return config;
  try {
    const parsed: unknown = JSON.parse(config.arguments ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function stepParam(tool: string, config: Record<string, string> | undefined): string | undefined {
  if (!config) return undefined;
  const fields = stepFields(tool, config);
  for (const [key, shown] of STEP_PARAMS) {
    const value = fields[key];
    if (typeof value !== 'string') continue;
    const line = cleanRecap(shown(withoutUnseen(value).trim().slice(0, STEP_PARAM_SCAN)), STEP_PARAM_MAX);
    if (line) return line;
  }
  return undefined;
}
