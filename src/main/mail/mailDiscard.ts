import type { MailFolder } from './mailBackend';

const DISCARD_WORDS = /trash|bin|junk|spam|deleted|垃圾|已刪除|已删除/i;

const DISCARD_LABELS = /^\\(trash|spam|junk)$/i;

export function namesDiscardFolder(text: string): boolean {
  return DISCARD_WORDS.test(text);
}

export function isDiscardFolder(folder: MailFolder): boolean {
  return folder.specialUse === '\\Trash' || folder.specialUse === '\\Junk';
}

export function isDiscardLabel(label: string): boolean {
  return DISCARD_LABELS.test(label.trim());
}
