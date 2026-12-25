import * as fs from 'node:fs';
import * as path from 'node:path';
import type { KbCarriedSummary, KbFileRow, KbFileVersion, KbIndex } from './kbIndex';
import { attachSummary, contentHash, nearness, rememberContent, sameVersion } from './kbMoved';
import { listKbFolder, statKbFile } from './kbSync';
import type { KbFolderFile } from './kbSync';

type Place = Pick<KbFolderFile, 'rel' | 'mtime' | 'size'>;

interface Written {
  path: string;
  at: number;
  model: string;
  hash: string;
  on?: KbFileVersion;
}

function othersSummaries(index: KbIndex, read: KbFileRow): Written[] {
  return [
    ...index.files().filter((row) => row.aiChars > 0).map((row) => ({ path: row.path, at: row.aiAt, model: row.aiModel, hash: row.hash, on: row })),
    ...index.carriedSummaries().map(({ path: rel, at, model, content }) => ({ path: rel, at, model, hash: content?.hash ?? '', on: content })),
  ].filter((summary) => summary.at !== read.aiAt || summary.model !== read.aiModel);
}

async function holderOf(index: KbIndex, folder: string, read: KbFileRow, signal: AbortSignal): Promise<Place | undefined> {
  if (!read.hash) return undefined;
  const { files } = await listKbFolder(folder);
  const others = othersSummaries(index, read);
  const sameSize = files
    .filter((file) => file.size === read.size && !others.some((summary) => isOn(summary, file)))
    .sort((a, b) => nearness(a, read.path) - nearness(b, read.path));
  for (const file of sameSize) {
    const hash = await contentHash(file.abs, signal).catch(() => '');
    if (hash === read.hash && !others.some((summary) => summary.path === file.rel && summary.hash === hash)) return file;
  }
  return undefined;
}

function isOn(summary: Written, file: Place): boolean {
  return summary.path === file.rel && summary.on !== undefined && sameVersion(summary.on, file);
}

async function isAnotherDocument(index: KbIndex, read: KbFileRow, here: KbFolderFile, signal: AbortSignal): Promise<boolean> {
  const hash = await contentHash(here.abs, signal).catch(() => '');
  return hash !== '' && othersSummaries(index, read).some((summary) => summary.hash === hash);
}

export async function storeFinishedSummary(
  index: KbIndex,
  folder: string,
  read: KbFileRow,
  summary: Omit<KbCarriedSummary, 'path' | 'source' | 'content'>,
  signal: AbortSignal,
): Promise<string | null> {
  const asRead: Place = { rel: read.path, mtime: read.mtime, size: read.size };
  const here = await statKbFile(path.join(folder, ...read.path.split('/')), read.path).catch(() => null);
  const holder = here && sameVersion(here, read) ? asRead : await holderOf(index, folder, read, signal);
  const keepsName = !holder && (here ? !(await isAnotherDocument(index, read, here, signal)) : !fs.existsSync(folder));
  signal.throwIfAborted();

  const place = holder ?? (keepsName ? asRead : undefined);
  const taken = othersSummaries(index, read).some((other) => (holder ? isOn(other, holder) : other.path === read.path));
  if (!place || taken) return null;
  const { rel, mtime, size } = place;
  const left = rel === read.path ? undefined : index.fileByPath(read.path);
  if (left && sameVersion(left, read)) index.setAi(read.path, '', [], '', 0);
  const stored: KbCarriedSummary = {
    ...summary, path: rel, source: { mtime, size }, ...(read.hash ? { content: { hash: read.hash, mtime, size } } : {}),
  };
  const row = index.fileByPath(rel);
  if (row && (rel === read.path || sameVersion(row, place))) attachSummary(index, stored);
  else index.carrySummaries([stored]);
  await rememberContent(index, folder, rel, signal);
  return rel;
}
