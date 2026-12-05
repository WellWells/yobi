import { uploadFallbackUrl } from '../../botChat/attachmentPlan';
import { getHiddenSources } from '../../config';
import { sendLog } from '../../helpers';
import { resolveAnalysisTarget } from '../../linkAnalysis';
import { byokTargetTakesImages } from '../../providers/byokClient';
import { pickStickerEmoji } from '../../stickerStore/emojiPick';
import { DEFAULT_STICKER_EMOJI } from '../../stickerStore/telegramSet';
import { isAnimatedWebp } from '../../stickerStore/webpFrames';
import { BYOK_IMAGE_MAX_FILES, PROVIDER_ATTACHMENT_POLICIES, isByokTargetUrl, providerFromUrl } from '../../../shared/types';
import { resolveStepTimeoutMs } from '../runtime';
import type { FlowExecutorDeps } from '../types';
import { execLlm } from './actions';
import { LOG_OF } from './stickerStoreFacts';
import type { Facts, StickerStoreIo } from './stickerStoreFacts';

export const EMOJI_GRACE_MS = 90_000;

export interface PackPicture {
  data: Buffer;
  still?: Buffer;
}

function takesPictures(providerUrl: string, count: number): boolean {
  if (isByokTargetUrl(providerUrl)) return byokTargetTakesImages(providerUrl) && count <= BYOK_IMAGE_MAX_FILES;
  return (PROVIDER_ATTACHMENT_POLICIES[providerFromUrl(providerUrl)]?.maxFiles ?? 0) >= count;
}

export function stickerEmojiModel(provider: string, runDefault: string, count: number): string {
  const trigger = provider.trim() || runDefault;
  const candidates = [resolveAnalysisTarget('stickerEmoji', ''), trigger, uploadFallbackUrl(getHiddenSources())];
  return candidates.find((url) => url && takesPictures(url, count)) ?? '';
}

export async function askWithPictures(
  deps: FlowExecutorDeps, provider: string, prompt: string, files: readonly string[], signal?: AbortSignal,
): Promise<string | null> {
  const model = stickerEmojiModel(provider, deps.getTargetUrl(), files.length);
  if (!model) return null;
  const quiet: FlowExecutorDeps = { ...deps, onStepOutput: undefined, onStepProgress: undefined, onSaveHistory: undefined };
  const config = { prompt, provider: model, attachments: files.join('\n'), __attachmentAllowlist: JSON.stringify(files) };
  return execLlm(config, quiet, resolveStepTimeoutMs('llm', deps), signal);
}

async function stillsOf(facts: Facts, pictures: readonly PackPicture[], io: StickerStoreIo, signal?: AbortSignal): Promise<Array<Buffer | null>> {
  const moving = pictures.map((picture) => isAnimatedWebp(picture.data));
  if (facts.source.store !== 'kakao' || !moving.some(Boolean)) return pictures.map((picture) => picture.still ?? picture.data);
  const stills = await io.downloadKakaoStills(facts.source.item, signal);
  return pictures.map((picture, index) => (moving[index] ? stills[index] ?? null : picture.data));
}

export interface StickerEmojiRequest {
  facts: Facts;
  pictures: readonly PackPicture[];
  provider: string;
  dir: string;
  deadline?: AbortSignal;
}

export async function stickerEmoji(
  request: StickerEmojiRequest, deps: FlowExecutorDeps, io: StickerStoreIo, signal?: AbortSignal,
): Promise<Array<string[] | null>> {
  const { facts, pictures, provider, dir, deadline } = request;
  const log = LOG_OF[facts.site];
  try {
    const stills = await stillsOf(facts, pictures, io, signal);
    const ask = (prompt: string, files: readonly string[], askSignal?: AbortSignal) => io.askWithPictures(deps, provider, prompt, files, askSignal);
    const picked = await pickStickerEmoji({ stills, title: facts.title, dir, ask, signal, ...(deadline ? { deadline } : {}) });
    const named = picked.emoji.filter((emoji) => emoji !== null).length;
    const why = picked.failure ? `: ${picked.failure}` : picked.asks === 0 ? '' : ' (it may not take pictures)';
    sendLog(named > 0
      ? `🏷️ [${log}] The model named the emoji of ${named} of ${pictures.length} stickers (${picked.sheets.length} sheet(s), ${picked.asks} request(s))${picked.failure ? `; the rest get ${DEFAULT_STICKER_EMOJI}${why}` : ''}`
      : `⚠️ [${log}] The model named no sticker's emoji${why}: every one gets ${DEFAULT_STICKER_EMOJI}`);
    return picked.emoji;
  } catch (err) {
    if (signal?.aborted) throw err;
    sendLog(`⚠️ [${log}] Naming the stickers' emoji failed, every one gets ${DEFAULT_STICKER_EMOJI}: ${err instanceof Error ? err.message : String(err)}`);
    return pictures.map(() => null);
  }
}
