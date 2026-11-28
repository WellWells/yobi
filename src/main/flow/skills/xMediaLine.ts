import * as path from 'node:path';
import { destinationLimitBytes, photoUrl, pickVariant } from '../../../shared/xMedia';
import { formatLimit, formatMegabytes } from '../../../shared/ytdl';
import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import { isLineSendableImage, isLineSendableVideo } from '../../line/flowMenu';
import { earlierCopy, type Delivered, type FetchPlan } from './mediaDelivery';
import { mediaReferer } from './mediaReferer';
import { chooseVariant, downloadTo, fetchVariantTo, isLocked, mediaFileName, mediaSource, sizedVariants, type SizedMediaVariant } from './postMediaFetch';
import { PostOverLimitError } from './postStream';
import type { XMedia } from './xPosts';

/*
 * A post's media for the LINE official account, which is handed addresses and fetches them itself:
 * - an address LINE shows (`isLineSendableImage`/`isLineSendableVideo`) goes as it is;
 * - one anyone may open but LINE does not show (no .jpg, .png or .mp4 in its path) goes as a link
 *   in the words, or a single one would arrive as no media at all;
 * - one only Yobi may fetch (the site's session, a `Referer`) is kept on the computer, within the
 *   person's own download limit, and the words say so.
 */

type PhotoSize = Parameters<typeof photoUrl>[1];

/** A picture's address at a size, when LINE can show it; "" otherwise. */
function picture(item: XMedia, size: PhotoSize): string {
  const url = photoUrl(item, size);
  return isLineSendableImage(url) && mediaReferer(url) === null ? url : '';
}

/** The file kept on the computer, or that it is over the person's limit. */
async function keep(
  plan: FetchPlan,
  file: string,
  source: string,
  fetchTo: (limit: number | null) => Promise<number>,
): Promise<Pick<Delivered, 'bytes' | 'kept' | 'source' | 'reused' | 'overLimit'>> {
  const limit = plan.keptLimitBytes;
  const earlier = await earlierCopy(source, plan.keptFolder, file);
  if (earlier) {
    if (limit !== null && earlier.bytes > limit) return { bytes: 0, overLimit: true };
    return { bytes: earlier.bytes, kept: earlier.target, source, ...(earlier.reused ? { reused: true } : {}) };
  }
  try {
    const bytes = await fetchTo(limit);
    sendLog(`⬇️ [Media] ${formatMegabytes(bytes)} → ${path.basename(file)} (kept on the computer: LINE cannot fetch it)`);
    return { bytes, kept: file, source };
  } catch (err) {
    if (err instanceof PostOverLimitError) return { bytes: 0, overLimit: true };
    throw err;
  }
}

async function linePhoto(plan: FetchPlan, count: number, item: XMedia, index: number, signal: AbortSignal): Promise<Delivered> {
  const shown = picture(item, 'medium');
  if (shown) return { target: shown, preview: '', kind: 'photo', bytes: 0 };
  const open = photoUrl(item, 'medium');
  if (mediaReferer(open) === null) return { target: '', preview: '', kind: 'photo', bytes: 0, link: open };
  const url = photoUrl(item, 'orig');
  const ext = path.extname(new URL(url).pathname) || '.jpg';
  const file = path.join(plan.jobDir, mediaFileName(plan.stem, index, count, ext));
  const source = mediaSource(plan.site, plan.post, index, 'photo:orig', url);
  return { target: '', preview: '', kind: 'photo', ...(await keep(plan, file, source, (limit) => downloadTo(url, file, limit, signal))) };
}

/** The best version LINE may be given by its address; null when none fits its limit and another way is left. */
async function openVariant(item: XMedia, signal: AbortSignal): Promise<SizedMediaVariant | null> {
  const variants = item.variants.filter((v) => !isLocked(v));
  if (variants.length === 0 && item.variants.length > 0) return null;
  if (variants.length === item.variants.length) return chooseVariant(item, 'line', signal);
  return pickVariant(await sizedVariants({ ...item, variants }, signal), item.durationMs, destinationLimitBytes('line'));
}

/** A post's picture or video as LINE gets it. */
export async function fetchLineItem(plan: FetchPlan, count: number, item: XMedia, index: number, signal: AbortSignal): Promise<Delivered> {
  if (item.kind === 'photo') return linePhoto(plan, count, item, index, signal);
  const open = await openVariant(item, signal);
  if (open) {
    // LINE refuses a preview over 1 MB; the small size, where the site serves one, keeps well under it.
    const preview = picture(item, 'small');
    if (isLineSendableVideo(open.url, preview)) return { target: open.url, preview, kind: item.kind, bytes: 0 };
    return { target: picture(item, 'medium'), preview: '', kind: 'photo', bytes: 0, link: open.url };
  }
  const poster = { target: picture(item, 'medium'), preview: '', kind: 'photo' as const };
  const best = pickVariant(await sizedVariants(item, signal), item.durationMs, plan.keptLimitBytes);
  if (!best) return { ...poster, bytes: 0, overLimit: true };
  const file = path.join(plan.jobDir, mediaFileName(plan.stem, index, count, '.mp4'));
  const source = mediaSource(plan.site, plan.post, index, `${item.kind}:${best.height}:${best.bitrate}`, best.url);
  return { ...poster, ...(await keep(plan, file, source, (limit) => fetchVariantTo(best, file, limit, signal))) };
}

/**
 * What the words add: the addresses LINE does not show, and what was kept on the computer. Where a
 * file sits is told only to someone who may know (`showPath`).
 */
export function lineNotes(items: readonly Delivered[], kept: readonly string[], about: { site: string; showPath: boolean; keptLimitBytes: number | null }): string {
  const strings = getLangCache();
  const links = items.flatMap((item) => (item.link ? [item.link] : []));
  const key = kept.some((file) => file.endsWith('.mp4')) ? 'xMedia.notice.lineVideoKept' : 'xMedia.notice.linePhotoKept';
  const keptLine = kept.length === 0
    ? []
    : [about.showPath
      ? t(strings, key, { site: about.site, file: kept.length === 1 ? kept[0] : path.dirname(kept[0]) })
      : t(strings, key === 'xMedia.notice.lineVideoKept' ? 'xMedia.notice.lineVideoKeptNoPath' : 'xMedia.notice.linePhotoKeptNoPath', { site: about.site })];
  const overLimit = items.some((item) => item.overLimit) && about.keptLimitBytes !== null
    ? [t(strings, 'xMedia.notice.lineOverLimit', { site: about.site, limit: formatLimit(about.keptLimitBytes) })]
    : [];
  return [...links, ...keptLine, ...overLimit].join('\n\n');
}
