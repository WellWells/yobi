import type { PromptAttachment } from '../../../shared/types';
import { isWebClient } from './webClient';

const DRAFT_KEY = 'yobi-web-draft';
const FILES_KEY = 'yobi-web-draft-files';
const LINKED_KEY = 'yobi-web-draft-linked';
const OWNER_KEY = 'yobi-web-draft-owner';
const ADDRESS_KEY = 'yobi-web-address';

function read(key: string): string {
  if (!isWebClient()) return '';
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function write(key: string, text: string): void {
  if (!isWebClient()) return;
  try {
    if (text) sessionStorage.setItem(key, text);
    else sessionStorage.removeItem(key);
  } catch { }
}

export function draftsAreOf(owner: string): void {
  if (read(OWNER_KEY) !== owner) for (const key of [DRAFT_KEY, FILES_KEY, LINKED_KEY, ADDRESS_KEY]) write(key, '');
  write(OWNER_KEY, owner);
}

export function keptAddress(): string {
  return read(ADDRESS_KEY);
}

export function rememberAddress(search: string): void {
  write(ADDRESS_KEY, search);
}

export function keptDraft(): string {
  return read(DRAFT_KEY);
}

export function keepDraft(text: string): void {
  write(DRAFT_KEY, text);
}

export function draftIsFromLink(): boolean {
  return read(LINKED_KEY) !== '' && keptDraft() !== '';
}

export function keepDraftFromLink(linked: boolean): void {
  write(LINKED_KEY, linked ? '1' : '');
}

export type KeptFile = Pick<PromptAttachment, 'name' | 'size' | 'mimeType' | 'path'>;

export function keptFiles(): KeptFile[] {
  try {
    return JSON.parse(read(FILES_KEY) || '[]') as KeptFile[];
  } catch {
    return [];
  }
}

export function keepFiles(files: readonly KeptFile[]): void {
  write(FILES_KEY, files.length ? JSON.stringify(files.map(({ name, size, mimeType, path }) => ({ name, size, mimeType, path }))) : '');
}
