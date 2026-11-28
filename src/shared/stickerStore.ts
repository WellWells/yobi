import { matchStickerRef } from './linkSites/rows';
import type { LinkMatch, StickerProductKind, StickerRef } from './linkSites/types';

/**
 * What a run does with a sticker shop product (LINE STORE, Kakao): nothing chosen yet (the menu),
 * its zip, a Telegram sticker set, or (an emoji or emoticon pack) a Telegram custom emoji set.
 */
export type StickerPick = '' | 'zip' | 'telegram' | 'emoji';
export type ChosenStickerPick = Exclude<StickerPick, ''>;

/** The words beside a product link that ask for its zip. */
export const STICKER_ZIP_WORDS: ReadonlySet<string> = new Set(['zip', 'download', '下載', '下载']);
/** The words beside a product link that ask for a Telegram sticker set. */
export const STICKER_MAKE_WORDS: ReadonlySet<string> = new Set(['sticker', 'stickers', 'telegram', '貼圖', '贴图']);
/** The words beside an emoji or emoticon pack link that ask for a Telegram custom emoji set. */
export const STICKER_EMOJI_WORDS: ReadonlySet<string> = new Set(['emoji', '表情']);

/*
 * What each product can be made into: a theme is only ever downloaded. A Kakao link does not tell a
 * mini emoticon pack (the one the menu offers as custom emoji) from a regular one, so its link takes
 * the emoji word whatever it is: typing it is asking for it.
 */
const PICKS: Readonly<Record<StickerProductKind, ReadonlySet<ChosenStickerPick>>> = {
  sticker: new Set(['zip', 'telegram']),
  emoji: new Set(['zip', 'telegram', 'emoji']),
  theme: new Set(['zip']),
  emoticon: new Set(['zip', 'telegram', 'emoji']),
};

/** The picks a product's menu can offer and its link takes beside it. */
export function picksFor(kind: StickerProductKind): ReadonlySet<ChosenStickerPick> {
  return PICKS[kind];
}

/** The pick a word names for this product; "" when it names none, or one the product does not take. */
function pickOf(word: string, kind: StickerProductKind): StickerPick {
  const lower = word.toLowerCase();
  const pick: StickerPick = STICKER_ZIP_WORDS.has(lower)
    ? 'zip'
    : STICKER_MAKE_WORDS.has(lower) ? 'telegram' : STICKER_EMOJI_WORDS.has(lower) ? 'emoji' : '';
  return pick && PICKS[kind].has(pick) ? pick : '';
}

export interface StickerInput {
  ref: StickerRef;
  pick: StickerPick;
}

/**
 * The product a step's input names and the menu word beside it, if any: the first token a
 * sticker row takes, and the first other token that is one of that product's words.
 */
export function parseStickerInput(raw: string): StickerInput | null {
  const tokens = raw.split(/\s+/).filter(Boolean);
  const index = tokens.findIndex((token) => matchStickerRef(token) !== null);
  const ref = index < 0 ? null : matchStickerRef(tokens[index] ?? '');
  if (!ref) return null;
  const pick = tokens.filter((_, i) => i !== index).map((token) => pickOf(token, ref.kind)).find((p) => p !== '') ?? '';
  return { ref, pick };
}

/**
 * Whether a link found in a message is the menu's: a product link alone, or with exactly one of
 * the words that product takes. Anything else beside it, a second link included, is a question for
 * the agent.
 */
export function isStickerMenuMatch(match: LinkMatch | null): match is LinkMatch<StickerRef> {
  if (match?.ref.shape !== 'sticker') return false;
  const words = match.prompt.split(/\s+/).filter(Boolean);
  return words.length === 0 || (words.length === 1 && pickOf(words[0] ?? '', match.ref.kind) !== '');
}

const PICK_WORD: Readonly<Record<ChosenStickerPick, string>> = { zip: 'zip', telegram: 'sticker', emoji: 'emoji' };

/** What a menu button sends: the product's link and the word, exactly as if typed. */
export function stickerPickInput(url: string, pick: ChosenStickerPick): string {
  return `${url} ${PICK_WORD[pick]}`;
}
