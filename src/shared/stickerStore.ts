import { matchStickerRef } from './linkSites/rows';
import type { LinkMatch, StickerProductKind, StickerRef } from './linkSites/types';

export type StickerPick = '' | 'zip' | 'telegram' | 'emoji';
export type ChosenStickerPick = Exclude<StickerPick, ''>;

export const STICKER_ZIP_WORDS: ReadonlySet<string> = new Set(['zip', 'download', '下載', '下载']);
export const STICKER_MAKE_WORDS: ReadonlySet<string> = new Set(['sticker', 'stickers', 'telegram', '貼圖', '贴图']);
export const STICKER_EMOJI_WORDS: ReadonlySet<string> = new Set(['emoji', '表情']);

const PICKS: Readonly<Record<StickerProductKind, ReadonlySet<ChosenStickerPick>>> = {
  sticker: new Set(['zip', 'telegram']),
  emoji: new Set(['zip', 'telegram', 'emoji']),
  theme: new Set(['zip']),
  emoticon: new Set(['zip', 'telegram', 'emoji']),
};

export function picksFor(kind: StickerProductKind): ReadonlySet<ChosenStickerPick> {
  return PICKS[kind];
}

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

export function parseStickerInput(raw: string): StickerInput | null {
  const tokens = raw.split(/\s+/).filter(Boolean);
  const index = tokens.findIndex((token) => matchStickerRef(token) !== null);
  const ref = index < 0 ? null : matchStickerRef(tokens[index] ?? '');
  if (!ref) return null;
  const pick = tokens.filter((_, i) => i !== index).map((token) => pickOf(token, ref.kind)).find((p) => p !== '') ?? '';
  return { ref, pick };
}

export function isStickerMenuMatch(match: LinkMatch | null): match is LinkMatch<StickerRef> {
  if (match?.ref.shape !== 'sticker') return false;
  const words = match.prompt.split(/\s+/).filter(Boolean);
  return words.length === 0 || (words.length === 1 && pickOf(words[0] ?? '', match.ref.kind) !== '');
}

const PICK_WORD: Readonly<Record<ChosenStickerPick, string>> = { zip: 'zip', telegram: 'sticker', emoji: 'emoji' };

export function stickerPickInput(url: string, pick: ChosenStickerPick): string {
  return `${url} ${PICK_WORD[pick]}`;
}
