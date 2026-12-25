import { startTransition } from 'react';
import type { OutputFile } from '../../../shared/types';
import { fileApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { heldFor } from '../utils/sendOrigin';

const isOpen = (path: string): boolean => useAppStore.getState().selectedFile?.path === path;

let begun = 0;
let shown = 0;

export function beginRead(): number {
  begun += 1;
  return begun;
}

export function isCurrentRead(path: string, read: number): boolean {
  return read > shown && isOpen(path);
}

export function showText(path: string, content: string | null, read: number = beginRead()): void {
  if (!isCurrentRead(path, read)) return;
  shown = read;
  const store = useAppStore.getState();
  if (content === null) store.failFileContent();
  else store.setFileContent(content);
}

export function showSavedContent(path: string, content: string): void {
  startTransition(() => showText(path, content));
}

async function readText(at: { path: string }): Promise<string | null> {
  const asked = at.path;
  const content = await fileApi.getContent(asked).catch(() => null);
  return content === null && at.path !== asked ? readText(at) : content;
}

export async function rereadConversation(path: string, settled?: () => void): Promise<void> {
  if (!isOpen(path)) {
    settled?.();
    return;
  }
  const read = beginRead();
  const at = { path };
  const content = await heldFor(at, readText(at));
  startTransition(() => {
    showText(at.path, content, read);
    settled?.();
  });
}

export function showConversation(file: OutputFile, settled?: () => void): Promise<void> {
  useAppStore.getState().selectFile(file);
  return rereadConversation(file.path, settled);
}

export function followLanguagePacks(): () => void {
  return useI18nStore.subscribe((now, before) => {
    if (now.localeTranslations !== before.localeTranslations) useAppStore.getState().readHeadingsAgain();
  });
}

function latestFiles(): Promise<OutputFile[]> {
  return fileApi.getList().catch(() => useAppStore.getState().files);
}

export async function openConversationFile(filePath: string): Promise<void> {
  const files = await latestFiles();
  useAppStore.getState().setFiles(files);
  const file = files.find((candidate) => candidate.path === filePath);
  if (file) await showConversation(file);
}

export async function showLanded(sendId: string, origin: string | undefined, filePath: string): Promise<void> {
  const latest = await latestFiles();
  const stillHere = (useAppStore.getState().selectedFile?.path ?? '') === (origin ?? '');
  const store = useAppStore.getState();
  store.setFiles(latest);

  const file = latest.find((candidate) => candidate.path === filePath);
  if (!stillHere || !file) {
    if (file) store.markFileUnread(file.path);
    store.clearPendingTurn(sendId);
    return;
  }

  await showConversation(file, () => useAppStore.getState().clearPendingTurn(sendId));
}
