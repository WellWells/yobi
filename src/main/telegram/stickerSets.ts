import { InputFile } from 'grammy';
import type { Api } from 'grammy';
import { StickerRateLimited } from '../stickerStore/telegramSet';
import type { TelegramStickerApi } from '../stickerStore/telegramSet';
import { isBotSelfAccount } from '../memory/memoryContext';
import { loadUserMemory } from '../memory/memoryStore';

/** The three Bot API calls a sticker set needs. */
export type StickerRawApi = Pick<Api, 'getStickerSet' | 'createNewStickerSet' | 'deleteStickerSet'>;

function errorCode(err: unknown): number | null {
  const code = (err as { error_code?: unknown } | null)?.error_code;
  return typeof code === 'number' ? code : null;
}

function retryAfter(err: unknown): number | null {
  const seconds = (err as { parameters?: { retry_after?: unknown } } | null)?.parameters?.retry_after;
  return typeof seconds === 'number' && seconds >= 0 ? seconds : null;
}

/**
 * The running Telegram bot as what making a sticker set needs. Telegram answers 400 for a set
 * name it does not know: that alone is "does not exist"; any other failure is a failure.
 */
export function stickerApiOf(raw: StickerRawApi | null, username: string, ownerId: () => Promise<number | null>): TelegramStickerApi {
  const api = (): StickerRawApi => {
    if (!raw) throw new Error('No Telegram bot is running');
    return raw;
  };
  return {
    username: () => (raw && username ? username : null),
    ownerId,
    exists: (name) => api().getStickerSet(name).then(() => true, (err: unknown) => {
      if (errorCode(err) === 400) return false;
      throw err;
    }),
    create: async ({ userId, name, title, stickers, emoji, type }) => {
      const uploads = stickers.map((sticker) => ({
        sticker: new InputFile(sticker.path), format: sticker.format, emoji_list: sticker.emoji?.length ? [...sticker.emoji] : [emoji],
      }));
      const other = type === 'custom_emoji' ? { sticker_type: 'custom_emoji' as const } : undefined;
      await api().createNewStickerSet(userId, name, title, uploads, other).catch((err: unknown) => {
        const seconds = errorCode(err) === 429 ? retryAfter(err) : null;
        throw seconds === null ? err : new StickerRateLimited(seconds);
      });
    },
    remove: async (name) => {
      await api().deleteStickerSet(name);
    },
  };
}

/**
 * The Telegram account a sticker set is made for: the first one marked as the owner ("me") that
 * is still paired with the bot. Null when there is none, or the memory file cannot be read.
 */
export async function telegramOwnerId(): Promise<number | null> {
  const state = await loadUserMemory().catch(() => null);
  if (!state) return null;
  const id = (state.botSelf.telegram ?? []).find((candidate) => isBotSelfAccount(state, 'telegram', candidate));
  const numeric = Number(id);
  return id && Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
}
