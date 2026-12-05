import type { OutputFile } from '../../../shared/types';
import type { ConversationFolder } from '../../../shared/conversationFolders';
import { folderKey } from '../../../shared/conversationFolders';
import type { SidebarViewPrefs } from '../../../shared/sidebarView';
import { folderRowKey, sortConversations, sortTime } from './sidebarOrder';
import type { TitleCompare } from './sidebarOrder';

export type TimeGroupKey = 'today' | 'yesterday' | 'past7' | 'past30' | 'older' | 'undated';

export const SIDEBAR_SECTIONS = ['knowledge', 'pinned', 'folders', 'conversations'] as const;
export type SidebarSectionKey = typeof SIDEBAR_SECTIONS[number];

export function isSidebarSectionKey(value: unknown): value is SidebarSectionKey {
  return typeof value === 'string' && (SIDEBAR_SECTIONS as readonly string[]).includes(value);
}

export interface SidebarKnowledgeBase {
  id: string;
  name: string;
}

export type SidebarRow =
  | { kind: 'section'; key: SidebarSectionKey; collapsed: boolean; empty?: true }
  | { kind: 'header'; key: TimeGroupKey }
  | { kind: 'folder'; folder: ConversationFolder; count: number; expanded: boolean }
  | { kind: 'knowledge'; base: SidebarKnowledgeBase }
  | {
    kind: 'file';
    file: OutputFile;
    group: TimeGroupKey;
    fileIndex: number;
    time: string;
    inFolder?: string;
  };

export interface SidebarRowModel {
  rows: SidebarRow[];
  rowIndexByFileIndex: number[];
  visibleFiles: OutputFile[];
  providers: string[];
  providerFilter: string | null;
}

export interface SidebarRowOptions {
  folders?: readonly ConversationFolder[];
  expanded?: ReadonlySet<string>;
  view?: SidebarViewPrefs;
  compareTitles?: TitleCompare;
  folderLabel?: (folder: ConversationFolder) => string;
  collapsed?: ReadonlySet<SidebarSectionKey>;
  provider?: string | null;
  knowledge?: readonly SidebarKnowledgeBase[];
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function calendarDaysBefore(then: Date, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(then)) / 86_400_000);
}

export function resolveTimeGroup(timestamp: string, now: Date): TimeGroupKey {
  if (!timestamp) return 'undated';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'undated';

  const days = calendarDaysBefore(date, now);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return 'past7';
  if (days < 30) return 'past30';
  return 'older';
}

export function buildTimeGroupHeads(timestamps: readonly string[], now: Date): (TimeGroupKey | null)[] {
  const groups = timestamps.map((timestamp) => resolveTimeGroup(timestamp, now));
  if (new Set(groups).size < 2) return groups.map(() => null);
  return groups.map((group, index) => (group === groups[index - 1] ? null : group));
}

export function sectionRowKey(key: string): string {
  return `section:${key}`;
}

export function knowledgeRowKey(id: string): string {
  return `kb:${id}`;
}

export function knowledgeOfRowKey(rowKey: string): string | null {
  return rowKey.startsWith('kb:') ? rowKey.slice('kb:'.length) : null;
}

export function sectionOfRowKey(rowKey: string): SidebarSectionKey | null {
  const key = rowKey.startsWith('section:') ? rowKey.slice('section:'.length) : null;
  return isSidebarSectionKey(key) ? key : null;
}

export function sidebarRowKey(row: SidebarRow): string {
  if (row.kind === 'header') return `group:${row.key}`;
  if (row.kind === 'section') return sectionRowKey(row.key);
  if (row.kind === 'knowledge') return knowledgeRowKey(row.base.id);
  return row.kind === 'folder' ? folderRowKey(row.folder.name) : row.file.path;
}

export function focusableRowKeys(rows: readonly SidebarRow[]): string[] {
  return rows.filter((row) => row.kind !== 'header').map(sidebarRowKey);
}

export function sectionOfFile(file: Pick<OutputFile, 'pinned' | 'folder'>): SidebarSectionKey {
  if (file.pinned) return 'pinned';
  return file.folder ? 'folders' : 'conversations';
}

const byLocale: TitleCompare = (a, b) => a.localeCompare(b);

function foldersToDraw(files: readonly OutputFile[], options: SidebarRowOptions): ConversationFolder[] {
  const label = options.folderLabel ?? ((folder: ConversationFolder) => folder.name);
  const compare = options.compareTitles ?? byLocale;
  const seen = new Map<string, ConversationFolder>();
  for (const folder of options.folders ?? []) seen.set(folderKey(folder.name), folder);
  for (const file of files) {
    if (file.folder && !seen.has(folderKey(file.folder))) seen.set(folderKey(file.folder), { name: file.folder, system: false });
  }
  return [...seen.values()].sort((a, b) => compare(label(a), label(b)));
}

function providersByUse(files: readonly OutputFile[]): string[] {
  const counts = new Map<string, number>();
  for (const file of files) {
    if (file.provider) counts.set(file.provider, (counts.get(file.provider) ?? 0) + 1);
  }
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!);
}

export function buildSidebarRows(files: readonly OutputFile[], now: Date, options: SidebarRowOptions = {}): SidebarRowModel {
  const rows: SidebarRow[] = [];
  const rowIndexByFileIndex: number[] = [];
  const visibleFiles: OutputFile[] = [];
  let providers: string[] = [];
  let providerFilter: string | null = null;
  const model = (): SidebarRowModel => ({ rows, rowIndexByFileIndex, visibleFiles, providers, providerFilter });
  const sort = options.view?.sort ?? 'activity';
  const pushFile = (file: OutputFile, group: TimeGroupKey, time: string, inFolder?: string): void => {
    const fileIndex = visibleFiles.length;
    visibleFiles.push(file);
    rowIndexByFileIndex.push(rows.length);
    rows.push({ kind: 'file', file, group, fileIndex, time, ...(inFolder ? { inFolder } : {}) });
  };
  const openSection = (key: SidebarSectionKey): boolean => {
    const collapsed = options.collapsed?.has(key) ?? false;
    rows.push({ kind: 'section', key, collapsed });
    return !collapsed;
  };

  if (options.knowledge) {
    if (options.knowledge.length === 0) rows.push({ kind: 'section', key: 'knowledge', collapsed: false, empty: true });
    else if (openSection('knowledge')) for (const base of options.knowledge) rows.push({ kind: 'knowledge', base });
  }

  const compareTitles = options.compareTitles ?? byLocale;
  const pinned = files.filter((file) => file.pinned);
  if (pinned.length > 0 && openSection('pinned')) {
    for (const file of pinned) pushFile(file, resolveTimeGroup(file.timestamp, now), file.timestamp);
  }

  const folders = foldersToDraw(files, options);
  const known = new Set(folders.map((folder) => folderKey(folder.name)));
  if (folders.length === 0 && files.length > 0) {
    rows.push({ kind: 'section', key: 'folders', collapsed: false, empty: true });
  } else if (folders.length > 0 && openSection('folders')) {
    for (const folder of folders) {
      const key = folderKey(folder.name);
      const inside = files.filter((file) => file.folder && folderKey(file.folder) === key);
      const expanded = options.expanded?.has(key) ?? false;
      rows.push({ kind: 'folder', folder, count: inside.length, expanded });
      if (!expanded) continue;
      for (const file of sortConversations(inside.filter((entry) => !entry.pinned), sort, compareTitles)) {
        const time = sortTime(file, sort);
        pushFile(file, resolveTimeGroup(time, now), time, folder.name);
      }
    }
  }

  const root = files.filter((file) => !file.pinned && !(file.folder && known.has(folderKey(file.folder))));
  providers = providersByUse(root);
  providerFilter = options.provider && providers.includes(options.provider) ? options.provider : null;
  const shown = sortConversations(
    providerFilter ? root.filter((file) => file.provider === providerFilter) : root,
    sort,
    compareTitles,
  );
  if (shown.length === 0 || !openSection('conversations')) return model();
  const byDate = (options.view?.groupByDate ?? true) && sort !== 'title';
  let previousGroup: TimeGroupKey | null = null;
  for (const file of shown) {
    const time = sortTime(file, sort);
    const group = resolveTimeGroup(time, now);
    if (byDate && group !== previousGroup) {
      rows.push({ kind: 'header', key: group });
      previousGroup = group;
    }
    pushFile(file, group, time);
  }

  return model();
}
