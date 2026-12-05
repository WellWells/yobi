export const SYSTEM_FOLDERS = {
  telegram: 'Telegram',
  line: 'LINE',
  discord: 'Discord',
  slack: 'Slack',
  flows: 'Flows',
} as const;

export type SystemFolderName = typeof SYSTEM_FOLDERS[keyof typeof SYSTEM_FOLDERS];

export interface ConversationFolder {
  name: string;
  system: boolean;
}

export const FOLDER_NAME_MAX = 64;

export type FolderNameProblem =
  | 'empty'
  | 'tooLong'
  | 'invalidChars'
  | 'leadingDot'
  | 'trailingDotOrSpace'
  | 'reserved'
  | 'system'
  | 'duplicate';

export type FolderActionError = FolderNameProblem | 'missing' | 'busy' | 'failed';

export interface FolderActionResult {
  ok: boolean;
  name?: string;
  error?: FolderActionError;
}

export interface FolderDeleteResult {
  ok: boolean;
  trashIds: string[];
  busy: number;
  failed: number;
  removed: boolean;
  error?: 'missing' | 'failed';
}

const INVALID_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function normalizeFolderName(raw: string): string {
  return typeof raw === 'string' ? raw.normalize('NFC').trim() : '';
}

export function folderKey(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

export function isSystemFolder(name: string): boolean {
  const key = folderKey(name);
  return Object.values(SYSTEM_FOLDERS).some((system) => folderKey(system) === key);
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export type FolderNameRules = 'disk' | 'label';

export function folderNameProblem(
  raw: string,
  existing: readonly string[],
  renaming?: string,
  rules: FolderNameRules = 'disk',
): FolderNameProblem | null {
  const name = normalizeFolderName(raw);
  if (!name) return 'empty';
  if ([...name].length > FOLDER_NAME_MAX) return 'tooLong';
  if ((rules === 'disk' ? INVALID_CHARS : CONTROL_CHARS).test(name)) return 'invalidChars';
  if (rules === 'disk') {
    if (name.startsWith('.')) return 'leadingDot';
    if (/[. ]$/.test(name)) return 'trailingDotOrSpace';
    if (WINDOWS_RESERVED.test(name)) return 'reserved';
  }
  const key = folderKey(name);
  const own = renaming === undefined ? null : folderKey(renaming);
  if (rules === 'disk' && isSystemFolder(name) && key !== own) return 'system';
  if (existing.some((other) => folderKey(other) === key && folderKey(other) !== own)) return 'duplicate';
  return null;
}

export function botConversationFolder(fileLabel: string | undefined): SystemFolderName | null {
  if (!fileLabel) return null;
  if (fileLabel === 'tg' || fileLabel.startsWith('tg-')) return SYSTEM_FOLDERS.telegram;
  if (fileLabel === 'line' || fileLabel.startsWith('line-')) return SYSTEM_FOLDERS.line;
  if (fileLabel === 'linepc' || fileLabel.startsWith('linepc-')) return SYSTEM_FOLDERS.line;
  if (fileLabel === 'discord' || fileLabel.startsWith('discord-')) return SYSTEM_FOLDERS.discord;
  if (fileLabel === 'slack' || fileLabel.startsWith('slack-')) return SYSTEM_FOLDERS.slack;
  return null;
}

export function folderOfRelativePath(relative: string): string | undefined {
  const segments = relative.split(/[\\/]+/).filter(Boolean);
  return segments.length > 1 ? segments[0] : undefined;
}

export function systemFolderLabelKey(name: string): string | null {
  return folderKey(name) === folderKey(SYSTEM_FOLDERS.flows) ? 'sidebar.folder.system.flows' : null;
}
