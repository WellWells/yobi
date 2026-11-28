import { FlowUserError } from '../flow/userError';

/*
 * A Telegram sticker set made from a sticker shop's pack (LINE, Kakao). Every set is made under the
 * app's Telegram bot and owned by the app's owner, whoever asked: Telegram wants a real user as the
 * owner, and the people who paste links are not meant to manage sets. The set's name is the pack's
 * id under this bot, so a pack is made once and asked-for again is only answered with its link.
 */

/**
 * Neither shop gives an emoji for a sticker and Telegram wants at least one: a sticker the model
 * did not name one for (`emojiPick.ts`) gets this.
 */
export const DEFAULT_STICKER_EMOJI = '😀';

const TITLE_MAX_CHARS = 64;
/** The longest wait Telegram may ask for that is still worth sitting through. */
const RATE_LIMIT_MAX_WAIT_S = 60;

/** A set of stickers, or of custom emoji (which only Telegram Premium can add and use). */
export type SetType = 'regular' | 'custom_emoji';

/** One converted sticker on disk, and which of Telegram's formats it is. */
export interface StickerFile {
  path: string;
  format: 'static' | 'video';
  /** The emoji it is filed under, the closest first; absent = the set's default. */
  emoji?: readonly string[];
}

/** Telegram answered "too many requests": try again after this many seconds. */
export class StickerRateLimited extends Error {
  constructor(readonly retryAfterS: number) {
    super(`Telegram asked to wait ${retryAfterS} s before making a sticker set`);
    this.name = 'StickerRateLimited';
  }
}

/** What making a set needs of the Telegram bot. */
export interface TelegramStickerApi {
  /** The bot's username, without the @; null while no Telegram bot is running. */
  username(): string | null;
  /** The Telegram account of the app's owner that is still paired with the bot; null when there is none. */
  ownerId(): Promise<number | null>;
  exists(name: string): Promise<boolean>;
  /**
   * Uploads the stickers and creates the set in one call, each under its own emoji or else `emoji`.
   * Throws `StickerRateLimited` on a 429.
   */
  create(input: { userId: number; name: string; title: string; stickers: readonly StickerFile[]; emoji: string; type: SetType }): Promise<void>;
  remove(name: string): Promise<void>;
}

/**
 * Where a pack is from: a LINE sticker pack, a LINE emoji pack, or a Kakao emoticon pack (by the
 * hash of its id, `kakaoSetId`).
 */
export type SetSource = 'sticker' | 'emoji' | 'kakao';

/**
 * The part of a set's name that says which pack and which kind of set: `line<id>` for a LINE
 * sticker pack (the key its sets were always made under), `le<id>` for a LINE emoji pack's sticker
 * set and `lc<id>` for its custom emoji set, `kakao<id>` for a Kakao pack's sticker set and
 * `kc<id>` for its custom emoji set. A LINE sticker pack makes no custom emoji.
 */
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

/** `<key>_by_<bot username>`: letters, digits and underscores, as Telegram requires; 62 characters at most. */
export function stickerSetName(key: string, botUsername: string): string {
  if (!/^[a-z][a-z0-9]{1,25}$/.test(key)) throw new Error(`Not a sticker set key: ${key}`);
  if (!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(botUsername)) throw new Error('Not a Telegram bot username');
  return `${key}_by_${botUsername}`;
}

/** The pack's title followed by `@<bot username>`, within Telegram's 64 characters: the title is cut, never the bot. */
export function stickerSetTitle(title: string, botUsername: string): string {
  const suffix = ` @${botUsername}`;
  const line = title.replace(/\s+/g, ' ').trim() || 'Stickers';
  const room = Math.max(1, TITLE_MAX_CHARS - Array.from(suffix).length);
  return `${Array.from(line).slice(0, room).join('').trimEnd()}${suffix}`;
}

export function stickerSetLink(name: string, type: SetType = 'regular'): string {
  return `https://t.me/${type === 'custom_emoji' ? 'addemoji' : 'addstickers'}/${name}`;
}

/**
 * The "add" link of the set already made from this pack under the running bot, or null: no bot,
 * no such set yet, or Telegram could not be asked (the menu then offers to make it, which looks
 * again before doing anything).
 */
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
  /** The set was already there: nothing was converted or uploaded now. */
  reused: boolean;
  /** How many stickers went into the set now; 0 for a reused one. */
  count: number;
}

/** Telegram's refusal of a sticker's emoji ("STICKER_EMOJI_INVALID", "invalid sticker emojis"). */
function refusedEmoji(err: unknown): boolean {
  return !(err instanceof StickerRateLimited) && /emoji/i.test(err instanceof Error ? err.message : String(err));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* The sets being made right now, by name: a second run for the same one waits for the first. */
const making = new Map<string, Promise<unknown>>();

/**
 * The pack's sticker set under this bot: the one already there, or a new one made from `files()`
 * — which is only asked for once the bot, the owner and the set's absence are known, so nothing
 * is downloaded or converted in vain. A set that fails while being made is deleted again.
 *
 * One set is made by one run at a time: converting takes long enough for two people to ask for
 * the same pack, and the second, refused the taken name, would otherwise clean up the first's set.
 */
export interface SetRequest {
  /** From `setKey`: which pack and which kind of set. */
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
      // An emoji the model named that Telegram will not file a sticker under refuses the whole
      // set: it is made again with the default for every sticker rather than not at all.
      if (!refusedEmoji(err) || !stickers.some((sticker) => sticker.emoji)) throw err;
      await api.remove(name).catch(() => {});
      await create(stickers.map(({ path: file, format }) => ({ path: file, format })));
    });
  } catch (err) {
    // A refused call usually made nothing; when it did make something, it must not stay behind.
    if (!(err instanceof StickerRateLimited)) await api.remove(name).catch(() => {});
    throw err;
  }
  return { name, link, reused: false, count: stickers.length };
}
