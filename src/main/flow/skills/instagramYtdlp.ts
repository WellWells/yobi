import { runYtdlpJson } from '../../downloader/ytdlpInvoke';
import { sendLog } from '../../helpers';
import { getSiteAccountStatus } from '../../siteAccounts';
import { createYtdlJobDir, removeYtdlJobDir } from '../../youtubeDownload';
import { parseInstagramUrl, type InstagramRef } from '../../../shared/instagramLinks';
import { siteLabel } from '../../../shared/linkSites/rows';
import { readInstagramThread, resolveInstagramShare } from './instagramReader';
import { arr, num, obj, str, type Json } from './jsonPick';
import { cdnUrl, idOf } from './metaMedia';
import type { XMedia, XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

export interface YtdlpInstagramRead {
  thread: XThread;
  complete: boolean;
}

export function ytdlpInstagramArgs(ref: InstagramRef): string[] {
  if (parseInstagramUrl(ref.url)?.url !== ref.url) throw new Error('yt-dlp only takes a rebuilt Instagram link');
  return [
    '--skip-download',
    '--dump-single-json',
    '--no-warnings',
    ref.kind === 'story' ? '--no-playlist' : '--yes-playlist',
  ];
}

function videoOf(entry: Json): XMedia | null {
  const width = num(entry.width);
  const height = num(entry.height);
  const seen = new Set<string>();
  const variants = arr(entry.formats).flatMap((raw) => {
    const format = obj(raw);
    const url = cdnUrl(format?.url);
    if (!format || !url || seen.has(url) || str(format.format_id).startsWith('dash-')) return [];
    if (str(format.protocol) !== 'https' || (str(format.ext) || 'mp4') !== 'mp4') return [];
    seen.add(url);
    return [{ url, bitrate: Math.round(num(format.tbr) * 1_000), width: num(format.width) || width, height: num(format.height) || height }];
  });
  if (variants.length === 0) return null;
  const copies = arr(entry.thumbnails)
    .map((t) => ({ url: cdnUrl(obj(t)?.url), width: num(obj(t)?.width), height: num(obj(t)?.height) }))
    .filter((c) => c.url && c.width > 0 && c.height > 0)
    .filter((c) => !(width > 0 && height > 0) || Math.abs(c.width / c.height - width / height) < 0.02)
    .sort((a, b) => b.width - a.width);
  const image = copies[0]?.url || cdnUrl(entry.thumbnail);
  return { kind: 'video', image, width, height, durationMs: Math.round(num(entry.duration) * 1_000), variants, copies };
}

function commentOf(raw: unknown, link: string): XPost | null {
  const comment = obj(raw);
  const id = idOf(comment?.id);
  const text = str(comment?.text);
  if (!comment || !id || !text || str(comment.parent) && str(comment.parent) !== 'root') return null;
  return {
    id, author: str(comment.author), name: '', createdAt: num(comment.timestamp) * 1_000, text,
    link: `${link}c/${id}/`, image: '', replyCount: 0, likeCount: num(comment.like_count),
    inReplyTo: '', isRepost: false, media: [], quoteMedia: [],
  };
}

export function readYtdlpInstagram(body: unknown, ref: InstagramRef): YtdlpInstagramRead | null {
  const info = obj(body);
  if (!info) return null;
  const playlist = str(info._type) === 'playlist';
  const entries = playlist ? arr(info.entries).map(obj).filter((e): e is Json => e !== undefined) : [info];
  const media = entries.map(videoOf).filter((m): m is XMedia => m !== null);
  if (media.length === 0) return null;
  const first = entries[0];
  const author = str(info.channel) || str(first.channel) || ref.author;
  const link = ref.url;
  const focal: XPost = {
    id: ref.id,
    author,
    name: str(info.uploader) || str(first.uploader),
    createdAt: num(info.timestamp || first.timestamp) * 1_000,
    text: ref.kind === 'post' ? str(info.description) : '',
    link,
    image: media[0].image,
    replyCount: num(info.comment_count),
    likeCount: num(info.like_count),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
  const replies = arr(info.comments).map((c) => commentOf(c, link)).filter((c): c is XPost => c !== null);
  return { thread: { focal, replies }, complete: !playlist && media.length === 1 };
}

export async function readInstagramWithYtdlp(ref: InstagramRef, signal?: AbortSignal): Promise<YtdlpInstagramRead | null> {
  const siteArgs = ytdlpInstagramArgs(ref);
  const dir = await createYtdlJobDir();
  try {
    const result = await runYtdlpJson({
      label: siteLabel('instagram'),
      url: ref.url,
      siteArgs,
      cwd: dir,
      ...(signal ? { signal } : {}),
    });
    if (!result) return null;
    if (result.code !== 0) {
      const reason = result.timedOut ? 'timed out' : result.stderr.trim().split('\n').at(-1) ?? `exit ${result.code}`;
      sendLog(`📷 [Instagram] yt-dlp gave no video (${reason}) — reading with Yobi's own reader`);
      return null;
    }
    const read = readYtdlpInstagram(JSON.parse(result.stdout) as unknown, ref);
    sendLog(read
      ? `📷 [Instagram] yt-dlp read ${read.thread.focal.media.length} video(s)`
      : '📷 [Instagram] yt-dlp found no video — reading with Yobi\'s own reader');
    return read;
  } finally {
    await removeYtdlJobDir(dir).catch(() => {});
  }
}

export async function readInstagramLink(
  url: string,
  signal?: AbortSignal,
  comments = true,
  signedIn = true,
  forOthers = false,
): Promise<XRead<XThread>> {
  const parsed = parseInstagramUrl(url);
  if (!parsed) return { status: 400, value: null };
  const ref = await resolveInstagramShare(parsed, signal);
  if (ref.kind !== 'post' && !signedIn) return readInstagramThread(ref.url, signal, comments, false);
  if (ref.kind === 'profile' || (signedIn && await getSiteAccountStatus('instagram').catch(() => false))) {
    return readInstagramThread(ref.url, signal, comments, signedIn, forOthers);
  }
  const viaYtdlp = await readInstagramWithYtdlp(ref, signal).catch((err: unknown) => {
    signal?.throwIfAborted();
    sendLog(`📷 [Instagram] yt-dlp could not run: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  });
  if (viaYtdlp?.complete) return { status: 200, value: viaYtdlp.thread };
  try {
    const own = await readInstagramThread(ref.url, signal, true, signedIn);
    if (own.value || !viaYtdlp) return own;
  } catch (err) {
    if (!viaYtdlp || signal?.aborted) throw err;
  }
  return { status: 200, value: viaYtdlp.thread };
}
