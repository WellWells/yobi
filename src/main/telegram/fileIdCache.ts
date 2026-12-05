import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { app } from 'electron';
import { writeFileAtomic } from '../atomicWrite';
import { Mutex } from '../flow/lanes';

export type TelegramFileKind = 'video' | 'audio' | 'photo' | 'document';

export interface UploadIdentity {
  bot: string;
  kind: TelegramFileKind;
  hash: string;
  size: number;
}

interface Entry extends UploadIdentity {
  fileId: string;
  usedAt: number;
}

export const MAX_FILE_IDS = 500;

let enabled = !process.env.VITEST;
let pathOverride: string | null = null;
let loaded: Map<string, Entry> | null = null;
const lock = new Mutex();

export function telegramFileIdsPath(): string {
  return pathOverride ?? path.join(app.getPath('userData'), 'telegram-file-ids.json');
}

export function setTelegramFileIdCache(options: { enabled: boolean; file?: string | null }): void {
  enabled = options.enabled;
  if (options.file !== undefined) pathOverride = options.file;
  loaded = null;
  hashes.clear();
}

function keyOf(id: UploadIdentity): string {
  return [id.bot, id.kind, id.hash, id.size].join('|');
}

function isEntry(value: unknown): value is Entry {
  const e = value as Partial<Entry> | null;
  return typeof e?.bot === 'string' && typeof e.kind === 'string' && typeof e.hash === 'string'
    && typeof e.size === 'number' && typeof e.fileId === 'string' && e.fileId !== '' && typeof e.usedAt === 'number';
}

async function entries(): Promise<Map<string, Entry>> {
  if (loaded) return loaded;
  let list: Entry[] = [];
  try {
    const parsed = JSON.parse(await fs.readFile(telegramFileIdsPath(), 'utf8')) as { files?: unknown };
    list = Array.isArray(parsed?.files) ? parsed.files.filter(isEntry) : [];
  } catch {
  }
  list.sort((a, b) => a.usedAt - b.usedAt);
  loaded = new Map(list.map((e) => [keyOf(e), e]));
  return loaded;
}

async function save(map: Map<string, Entry>): Promise<void> {
  while (map.size > MAX_FILE_IDS) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
  const file = telegramFileIdsPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(file, JSON.stringify({ files: [...map.values()] }));
}

export function botIdOf(token: string | undefined): string {
  const id = (token ?? '').split(':')[0] ?? '';
  return /^\d+$/.test(id) ? id : '';
}

const hashes = new Map<string, string>();
const MAX_HASHES = 200;

async function hashFile(file: string): Promise<{ hash: string; size: number }> {
  const stat = await fs.stat(file);
  const memo = `${path.resolve(file)}|${stat.size}|${stat.mtimeMs}`;
  const known = hashes.get(memo);
  if (known) return { hash: known, size: stat.size };
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk as Buffer);
  const hash = digest.digest('hex');
  hashes.set(memo, hash);
  if (hashes.size > MAX_HASHES) {
    const oldest = hashes.keys().next().value;
    if (oldest !== undefined) hashes.delete(oldest);
  }
  return { hash, size: stat.size };
}

export async function uploadIdentity(bot: string, kind: TelegramFileKind, file: string, upload?: Buffer): Promise<UploadIdentity | null> {
  if (!enabled || !bot) return null;
  try {
    if (upload) return { bot, kind, hash: createHash('sha256').update(upload).digest('hex'), size: upload.length };
    return { bot, kind, ...(await hashFile(file)) };
  } catch {
    return null;
  }
}

export async function savedFileId(id: UploadIdentity): Promise<string | null> {
  if (!enabled) return null;
  return lock.runExclusive(async () => (await entries()).get(keyOf(id))?.fileId ?? null);
}

export async function rememberFileId(id: UploadIdentity, fileId: string, now = Date.now()): Promise<void> {
  if (!enabled || !fileId) return;
  await lock.runExclusive(async () => {
    const map = await entries();
    const key = keyOf(id);
    map.delete(key);
    map.set(key, { bot: id.bot, kind: id.kind, hash: id.hash, size: id.size, fileId, usedAt: now });
    await save(map);
  });
}

export async function forgetFileId(id: UploadIdentity): Promise<void> {
  if (!enabled) return;
  await lock.runExclusive(async () => {
    const map = await entries();
    if (map.delete(keyOf(id))) await save(map);
  });
}

export function isFileIdRefused(err: unknown): boolean {
  const e = err as { error_code?: unknown } | null;
  return e?.error_code === 400 || /\b400\b.*Bad Request|Bad Request.*\b400\b/i.test(String(err));
}

export interface SavedIdSend<M> {
  identity: UploadIdentity | null;
  byId(fileId: string): Promise<M>;
  upload(): Promise<M>;
  idOf(message: M): string | undefined;
  onLog(message: string): void;
  label: string;
}

export async function sendWithSavedFileId<M>(send: SavedIdSend<M>): Promise<M> {
  const { identity } = send;
  const saved = identity ? await savedFileId(identity).catch(() => null) : null;
  if (identity && saved) {
    try {
      const message = await send.byId(saved);
      send.onLog(`♻️ [telegram] Sent ${send.label} by its saved file_id — no upload`);
      await rememberFileId(identity, saved).catch(() => {});
      return message;
    } catch (err) {
      if (!isFileIdRefused(err)) throw err;
      await forgetFileId(identity).catch(() => {});
      send.onLog(`[telegram] The saved file_id of ${send.label} was refused (${String(err)}); uploading it again`);
    }
  }
  const message = await send.upload();
  const fileId = send.idOf(message);
  if (identity && fileId) await rememberFileId(identity, fileId).catch(() => {});
  return message;
}
