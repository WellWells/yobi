import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { chunkDocument } from './kbChunk';
import type { KbCarriedSummary, KbContent, KbFileRow, KbFileVersion, KbIndex } from './kbIndex';
import type { KbFolderFile } from './kbSync';

export function sameVersion(a: KbFileVersion, b: KbFileVersion): boolean {
  return a.mtime === b.mtime && a.size === b.size;
}

export async function contentHash(file: string, signal?: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  for await (const bytes of fs.createReadStream(file, { signal })) hash.update(bytes as Buffer);
  return hash.digest('hex');
}

async function isAsIndexed(file: string, row: KbFileRow): Promise<boolean> {
  const stat = await fs.promises.stat(file);
  return Math.floor(stat.mtimeMs) === row.mtime && stat.size === row.size;
}

export async function indexedContent(file: string, row: KbFileRow, signal?: AbortSignal): Promise<string> {
  try {
    if (!(await isAsIndexed(file, row))) return '';
    const hash = await contentHash(file, signal);
    return (await isAsIndexed(file, row)) ? hash : '';
  } catch {
    return '';
  }
}

export async function rememberContent(index: KbIndex, folder: string, rel: string, signal?: AbortSignal): Promise<void> {
  const row = index.fileByPath(rel);
  if (!row || row.aiChars === 0 || row.hash) return;
  const hash = await indexedContent(path.join(folder, ...rel.split('/')), row, signal);
  if (hash) index.setHash(row, hash);
}

export async function rememberSummarisedContent(index: KbIndex, folder: string): Promise<void> {
  for (const row of index.files()) if (!row.hash) await rememberContent(index, folder, row.path);
}

export function attachSummary(index: KbIndex, summary: KbCarriedSummary): void {
  const { path: rel, text, model, at, source, cut, content } = summary;
  index.setAi(rel, text, chunkDocument(`${path.basename(rel)} › Summary`, text), model, at, source, cut);
  if (content) index.setHash({ path: rel, mtime: content.mtime, size: content.size }, content.hash);
}

export function restoreCarriedSummary(index: KbIndex, rel: string, undecided = false): void {
  const row = index.fileByPath(rel);
  const carried = row && index.carriedSummary(rel);
  if (!carried) return;
  const isItsOwn = carried.content !== undefined && sameVersion(carried.content, row);
  if (row.aiChars === 0 || isItsOwn) attachSummary(index, carried);
  if (!undecided) index.forgetCarried(rel);
}

export function nearness(file: KbFolderFile, rel: string): number {
  if (file.rel === rel) return 0;
  return path.basename(file.rel) === path.basename(rel) ? 1 : 2;
}

interface Seeking extends Omit<KbCarriedSummary, 'text' | 'content'> {
  content: KbContent;
  waiting: boolean;
}

function seekingSummaries(index: KbIndex, rows: readonly KbFileRow[]): Seeking[] {
  const waiting = new Map(index.carriedSummaries().map(({ text: _text, ...summary }) => [summary.path, summary]));
  const onRows = rows.filter((row) => row.hash && waiting.get(row.path)?.at !== row.aiAt).map((row): Seeking => ({
    path: row.path,
    model: row.aiModel,
    at: row.aiAt,
    source: { mtime: row.aiMtime, size: row.aiSize },
    ...(row.aiCut ? { cut: row.aiCut } : {}),
    content: { hash: row.hash, mtime: row.mtime, size: row.size },
    waiting: false,
  }));
  return [...onRows, ...[...waiting.values()].flatMap(({ content, ...summary }) => (content ? [{ ...summary, content, waiting: true }] : []))];
}

const isCurrent = (summary: Seeking): boolean => sameVersion(summary.source, summary.content);

function writtenAt(index: KbIndex): Map<string, string> {
  const at = new Map(index.files().map((row) => [row.path, String(row.aiAt)]));
  for (const waiting of index.carriedSummaries()) at.set(waiting.path, `${at.get(waiting.path) ?? 0} ${waiting.at}`);
  return at;
}

export async function carryMovedSummaries(
  index: KbIndex,
  files: readonly KbFolderFile[],
  { gone, changed, signal }: { gone: ReadonlySet<string>; changed: ReadonlySet<string>; signal?: AbortSignal },
): Promise<ReadonlySet<string>> {
  const undecided = new Set<string>();
  const summarised = index.files().filter((row) => row.aiChars > 0);
  const leaves = (row: KbFileRow): boolean => gone.has(row.path) || changed.has(row.path);
  const seeking = seekingSummaries(index, summarised.filter(leaves));
  if (seeking.length === 0) return undecided;

  const before = writtenAt(index);
  const staying = new Set(summarised.filter((row) => !leaves(row)).map((row) => row.path));
  const bySize = new Map<number, KbFolderFile[]>();
  for (const file of files) {
    if (staying.has(file.rel)) continue;
    const sameSize = bySize.get(file.size);
    if (sameSize) sameSize.push(file);
    else bySize.set(file.size, [file]);
  }
  const pairs = seeking
    .flatMap((summary) => (bySize.get(summary.content.size) ?? []).map((file) => ({ summary, file, near: nearness(file, summary.path) })))
    .sort((a, b) => a.near - b.near || Number(isCurrent(b.summary)) - Number(isCurrent(a.summary)) || b.summary.at - a.summary.at);

  const hashes = new Map<KbFolderFile, string>();
  const homes = new Map<Seeking, KbFolderFile>();
  const taken = new Set<KbFolderFile>();
  for (const { summary, file } of pairs) {
    if (homes.has(summary) || taken.has(file)) continue;
    if (file.rel !== summary.path || !sameVersion(file, summary.content)) {
      const hash = hashes.get(file) ?? await contentHash(file.abs, signal).catch(() => '');
      if (signal?.aborted) return undecided;
      hashes.set(file, hash);
      if (!hash) undecided.add(summary.path);
      if (hash !== summary.content.hash) continue;
    }
    homes.set(summary, file);
    taken.add(file);
    undecided.delete(summary.path);
  }

  const now = writtenAt(index);
  const settled = [...homes].filter(([summary, file]) => [summary.path, file.rel].every((rel) => before.get(rel) === now.get(rel)));
  const texts = new Map(index.carriedSummaries().map(({ path: rel, text }) => [rel, text]));
  index.moveSummaries(settled.map(([summary, file]) => {
    const { waiting, path: from, ...rest } = summary;
    const version = { mtime: file.mtime, size: file.size };
    return {
      from,
      waiting,
      to: {
        ...rest,
        path: file.rel,
        text: (waiting ? texts.get(from) : undefined) ?? index.aiText(from),
        source: isCurrent(summary) ? version : summary.source,
        content: { ...version, hash: summary.content.hash },
      },
    };
  }));
  for (const [, { rel }] of settled) if (!changed.has(rel)) restoreCarriedSummary(index, rel);
  return undecided;
}
