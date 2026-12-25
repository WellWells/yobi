import { Download, FolderOpen, type LucideIcon } from 'lucide-react';
import { attachmentApi, fileApi, systemApi } from '../api/electronApi';
import { ATTACHMENT_STASH_MAX_BYTES } from '../../../shared/types';
import { isMac } from './keyLabels';
import { isWebClient } from './webClient';

async function pathOf(file: File): Promise<string> {
  if (!isWebClient()) return systemApi.getPathForFile(file);
  if (file.size > ATTACHMENT_STASH_MAX_BYTES) return '';
  try {
    return (await attachmentApi.stashBytes({ name: file.name, mimeType: file.type, data: new Uint8Array(await file.arrayBuffer()) })).path;
  } catch {
    return '';
  }
}

export async function pathsOf(files: readonly File[]): Promise<string[]> {
  const paths: string[] = [];
  for (const file of files) paths.push(await pathOf(file));
  return paths.filter(Boolean);
}

export function fileButton(): { icon: LucideIcon; labelKey: string; run: (file: string) => void } {
  if (isWebClient()) return { icon: Download, labelKey: 'web.saveFile', run: (file) => { void fileApi.turnFileAction('copy', file); } };
  return {
    icon: FolderOpen,
    labelKey: isMac ? 'context.showInFolder.mac' : 'context.showInFolder',
    run: (file) => { void fileApi.showInFolder(file); },
  };
}
