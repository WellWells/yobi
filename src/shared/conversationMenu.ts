export const CONVERSATION_MENU_COMMANDS = [
  'new',
  'togglePin',
  'editTitle',
  'reveal',
  'exportPdf',
  'exportPng',
  'exportMarkdown',
  'moveToFolder',
  'moveToNewFolder',
  'delete',
] as const;

export type ConversationMenuCommand = typeof CONVERSATION_MENU_COMMANDS[number];

export interface ConversationMenuFolder {
  name: string;
  label: string;
}

export interface ConversationMenuTarget {
  path: string;
  pinned: boolean;
  folder: string | null;
  folders: ConversationMenuFolder[];
}

export interface ConversationMenuCommandEvent {
  command: ConversationMenuCommand;
  path: string | null;
  folder?: string;
}

export const CONVERSATION_MENU_FOLDER_CAP = 100;

function parseMenuFolders(value: unknown): ConversationMenuFolder[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return undefined;
  const folders: ConversationMenuFolder[] = [];
  for (const entry of value.slice(0, CONVERSATION_MENU_FOLDER_CAP)) {
    if (!entry || typeof entry !== 'object') return undefined;
    const { name, label } = entry as Record<string, unknown>;
    if (typeof name !== 'string' || !name || typeof label !== 'string') return undefined;
    folders.push({ name, label: label || name });
  }
  return folders;
}

export function parseConversationMenuTarget(value: unknown): ConversationMenuTarget | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== 'object') return undefined;
  const { path, pinned, folder, folders } = value as Record<string, unknown>;
  if (typeof path !== 'string' || !path || typeof pinned !== 'boolean') return undefined;
  if (folder !== undefined && folder !== null && typeof folder !== 'string') return undefined;
  const parsedFolders = parseMenuFolders(folders);
  if (!parsedFolders) return undefined;
  return { path, pinned, folder: typeof folder === 'string' && folder ? folder : null, folders: parsedFolders };
}
