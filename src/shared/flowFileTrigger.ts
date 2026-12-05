import type { TriggerConfig } from './types';

export const FILE_TRIGGER_PATH_VAR = 'file';
export const FILE_TRIGGER_NAME_VAR = 'file.name';

const PATTERN_SPLIT_RE = /[;,\n]+/;

export function parseWatchPatterns(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(PATTERN_SPLIT_RE)
    .map((p) => p.trim())
    .filter(Boolean);
}

function globToRegExp(glob: string): RegExp {
  let source = '';
  for (const ch of glob) {
    if (ch === '*') source += '.*';
    else if (ch === '?') source += '.';
    else source += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`, 'i');
}

export function matchesWatchPattern(name: string, patterns: readonly string[]): boolean {
  if (patterns.length === 0) return true;
  return patterns.some((pattern) => globToRegExp(pattern).test(name));
}

const PARTIAL_SUFFIXES = ['.crdownload', '.part', '.partial', '.tmp', '.download'] as const;

export const PARTIAL_SIBLING_SUFFIXES: readonly string[] = ['.crdownload', '.part', '.download'];

const SYSTEM_FILE_NAMES = new Set(['thumbs.db', 'desktop.ini']);

export function isTemporaryFileName(name: string): boolean {
  const lower = name.toLowerCase();
  if (!lower || lower.startsWith('.') || lower.startsWith('~$')) return true;
  if (SYSTEM_FILE_NAMES.has(lower)) return true;
  return PARTIAL_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export function isTemporaryFolderName(name: string): boolean {
  return isTemporaryFileName(name);
}

export function isUsableWatchFolder(raw: string | undefined): boolean {
  const folder = (raw ?? '').trim();
  if (!folder) return false;
  if (folder === '~' || folder.startsWith('~/') || folder.startsWith('~\\')) return true;
  return /^[a-z]:[\\/]/i.test(folder) || folder.startsWith('\\\\') || folder.startsWith('/');
}

export function hasFileTrigger(triggers: readonly TriggerConfig[]): boolean {
  return triggers.some((trigger) => trigger.type === 'file');
}
