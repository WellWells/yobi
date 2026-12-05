import type { FolderActionError, FolderActionResult } from './conversationFolders';
import { FOLDER_NAME_MAX, folderKey, normalizeFolderName } from './conversationFolders';
import type { FlowDefinition } from './types';

export const FLOW_FOLDERS_FILE = 'flow-folders.json';

export interface FlowFolder {
  name: string;
  flowIds: string[];
}

export type FlowFolderResult = FolderActionResult;

export interface FlowFolderDeleteResult {
  ok: boolean;
  flowIds: string[];
  error?: 'missing' | 'failed';
}

export interface FlowFolderMoveResult {
  ok: boolean;
  flows?: FlowDefinition[];
  error?: FolderActionError;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function parseFlowFolders(raw: unknown): FlowFolder[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const list = (raw as { folders?: unknown }).folders;
  if (!Array.isArray(list)) return null;
  const names = new Set<string>();
  const filed = new Set<string>();
  const folders: FlowFolder[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const { name: rawName, flowIds: rawIds } = entry as { name?: unknown; flowIds?: unknown };
    const name = isString(rawName) ? normalizeFolderName(rawName) : '';
    if (!name || [...name].length > FOLDER_NAME_MAX || names.has(folderKey(name))) continue;
    names.add(folderKey(name));
    const flowIds: string[] = [];
    for (const id of Array.isArray(rawIds) ? rawIds : []) {
      if (!isString(id) || !id || filed.has(id)) continue;
      filed.add(id);
      flowIds.push(id);
    }
    folders.push({ name, flowIds });
  }
  return folders;
}

export function placeFlows(
  order: readonly string[],
  folderOf: (id: string) => string,
  moving: readonly string[],
  target: string,
  before?: string,
): string[] {
  const movingSet = new Set(moving);
  const moved = order.filter((id) => movingSet.has(id));
  if (moved.length === 0) return [...order];
  const rest = order.filter((id) => !movingSet.has(id));
  const beforeIndex = before === undefined ? -1 : rest.indexOf(before);
  if (beforeIndex >= 0) return [...rest.slice(0, beforeIndex), ...moved, ...rest.slice(beforeIndex)];
  const targetKey = folderKey(target);
  let lastIndex = -1;
  rest.forEach((id, index) => { if (folderKey(folderOf(id)) === targetKey) lastIndex = index; });
  if (lastIndex >= 0) return [...rest.slice(0, lastIndex + 1), ...moved, ...rest.slice(lastIndex + 1)];
  return target === '' ? [...rest, ...moved] : [...order];
}
