import type { OutputFile } from '../../../shared/types';
import type { ConversationSort } from '../../../shared/sidebarView';
import { folderKey } from '../../../shared/conversationFolders';

export type TitleCompare = (a: string, b: string) => number;

export function conversationTitle(file: Pick<OutputFile, 'preview' | 'name'>): string {
  return (file.preview || file.name).trim();
}

export function sortTime(file: Pick<OutputFile, 'timestamp' | 'createdAt'>, sort: ConversationSort): string {
  return sort === 'created' ? file.createdAt || file.timestamp : file.timestamp;
}

export function sortConversations(files: readonly OutputFile[], sort: ConversationSort, compareTitles: TitleCompare): OutputFile[] {
  if (sort === 'activity') return [...files];
  const indexed = files.map((file, index) => ({ file, index }));
  indexed.sort((a, b) => {
    if (sort === 'title') return compareTitles(conversationTitle(a.file), conversationTitle(b.file)) || a.index - b.index;
    const ta = sortTime(a.file, sort);
    const tb = sortTime(b.file, sort);
    if (ta !== tb) {
      if (!ta) return 1;
      if (!tb) return -1;
      return tb.localeCompare(ta);
    }
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.file);
}

export function folderRowKey(name: string): string {
  return `folder:${folderKey(name)}`;
}
