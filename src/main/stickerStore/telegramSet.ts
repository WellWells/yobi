import { FlowUserError } from '../flow/userError';

export const DEFAULT_STICKER_EMOJI = '😀';

const TITLE_MAX_CHARS = 64;
const RATE_LIMIT_MAX_WAIT_S = 60;

export type SetType = 'regular' | 'custom_emoji';

export interface StickerFile {
  path: string;
  format: 'static' | 'video';
  emoji?: readonly string[];
}

export class StickerRateLimited extends Error {
  constructor(readonly retryAfterS: number) {
    super(`Telegram asked to wait ${retryAfterS} s before making a sticker set`);
    this.name = 'StickerRateLimited';
  }
}

export interface TelegramStickerApi {
  username(): string | null;
  ownerId(): Promise<number | null>;
  exists(name: string): Promise<boolean>;
  create(input: { userId: number; name: string; title: string; stickers: readonly StickerFile[]; emoji: string; type: SetType }): Promise<void>;
  remove(name: string): Promise<void>;
}

export type SetSource = 'sticker' | 'emoji' | 'kakao';

export function setKey(source: SetSource, packId: string, type: SetType): string {
  if (source === 'kakao') {
    if (!/^[0-9a-f]{20}$/.test(packId)) throw new Error(`Not a Kakao set id: ${packId}`);
    return `${type === 'custom_emoji' ? 'kc' : 'kakao'}${packId}`;
  }
  if (source === 'sticker') {
    if (!/^\d{1,12}$/.test(packId)) throw new Error(`Not a LINE sticker pack id: ${packId}`);
    if (type !== 'regular') throw new Error('A LINE sticker pack makes no custom emoji');
    return `line${packId}`;
  }
  if (!/^[0-9a-f]{24}$/.test(packId)) throw new Error(`Not a LINE emoji pack id: ${packId}`);
  return `${type === 'custom_emoji' ? 'lc' : 'le'}${packId}`;
}

export function stickerSetName(key: string, botUsername: string): string {
  if (!/^[a-z][a-z0-9]{1,25}$/.test(key)) throw new Error(`Not a sticker set key: ${key}`);
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(botUsername)) throw new Error('Not a Telegram bot username');
  return `${key}_by_${botUsername}`;
}

export function stickerSetTitle(title: string, botUsername: string): string {
  const suffix = ` @${botUsername}`;
  const line = title.replace(/\s+/g, ' ').trim() || 'Stickers';
  const room = Math.max(1, TITLE_MAX_CHARS - Array.from(suffix).length);
  return `${Array.from(line).slice(0, room).join('').trimEnd()}${suffix}`;
}

export function stickerSetLink(name: string, type: SetType = 'regular'): string {
  return `https://t.me/${type === 'custom_emoji' ? 'addemoji' : 'addstickers'}/${name}`;
}

export async function madeStickerSetLink(api: TelegramStickerApi | undefined, key: string, type: SetType): Promise<string | null> {
  const username = api?.username() ?? null;
  if (!api || !username) return null;
  const name = stickerSetName(key, username);
  try {
    return (await api.exists(name)) ? stickerSetLink(name, type) : null;
  } catch {
    return null;
  }
}

export interface EnsureStickerSetOptions {
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

export interface MadeStickerSet {
  name: string;
  link: string;
  reused: boolean;
  count: number;
}

function refusedEmoji(err: unknown): boolean {
  return !(err instanceof StickerRateLimited) && /emoji/i.test(err instanceof Error ? err.message : String(err));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const making = new Map<string, Promise<unknown>>();

export interface SetRequest {
  key: string;
  title: string;
  type: SetType;
}

export async function ensureStickerSet(
  api: TelegramStickerApi | undefined,
  pack: SetRequest,
  files: () => Promise<readonly StickerFile[]>,
  options: EnsureStickerSetOptions = {},
): Promise<MadeStickerSet> {
  const username = api?.username() ?? null;
  if (!api || !username) throw new FlowUserError('flow.error.stickerNoBot', {}, 'No Telegram bot is running to make the sticker set under');
  const name = stickerSetName(pack.key, username);
  const run = (making.get(name) ?? Promise.resolve()).catch(() => {}).then(() => makeStickerSet(api, username, name, pack, files, options));
  making.set(name, run);
  try {
    return await run;
  } finally {
    if (making.get(name) === run) making.delete(name);
  }
}

async function makeStickerSet(
  api: TelegramStickerApi,
  username: string,
  name: string,
  pack: SetRequest,
  files: () => Promise<readonly StickerFile[]>,
  options: EnsureStickerSetOptions,
): Promise<MadeStickerSet> {
  options.signal?.throwIfAborted();
  const link = stickerSetLink(name, pack.type);
  if (await api.exists(name)) return { name, link, reused: true, count: 0 };
  const userId = await api.ownerId();
  if (userId === null) {
    throw new FlowUserError('flow.error.stickerNoOwner', {}, 'No paired Telegram account is marked as the owner, so the sticker set has nobody to belong to');
  }
  const stickers = await files();
  options.signal?.throwIfAborted();
  if (stickers.length === 0) {
    throw new FlowUserError('flow.error.stickerAllSkipped', {}, 'Every sticker was over Telegram\'s size limit after converting');
  }
  const input = { userId, name, title: stickerSetTitle(pack.title, username), stickers, emoji: DEFAULT_STICKER_EMOJI, type: pack.type };
  const create = (stickerList: readonly StickerFile[]): Promise<void> => api.create({ ...input, stickers: stickerList }).catch(async (err: unknown) => {
    if (!(err instanceof StickerRateLimited) || err.retryAfterS > RATE_LIMIT_MAX_WAIT_S) throw err;
    await (options.sleep ?? defaultSleep)(err.retryAfterS * 1_000);
    options.signal?.throwIfAborted();
    await api.create({ ...input, stickers: stickerList });
  });
  try {
    await create(stickers).catch(async (err: unknown) => {
      if (!refusedEmoji(err) || !stickers.some((sticker) => sticker.emoji)) throw err;
      await api.remove(name).catch(() => {});
      await create(stickers.map(({ path: file, format }) => ({ path: file, format })));
    });
  } catch (err) {
    if (!(err instanceof StickerRateLimited)) await api.remove(name).catch(() => {});
    throw err;
  }
  return { name, link, reused: false, count: stickers.length };
}
