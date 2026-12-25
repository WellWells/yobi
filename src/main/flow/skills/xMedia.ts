import * as path from 'node:path';
import { config as appConfig } from '../../config';
import { recordDownloads } from '../../downloadsCache';
import { getLangCache, t } from '../../i18n';
import { sendLog } from '../../helpers';
import { describeVideoFile } from '../../providers/geminiVideo';
import { cleanupYtdlJobs, createYtdlJobDir, removeYtdlJobDir } from '../../youtubeDownload';
import {
  autoGeminiReader,
  destinationLimitBytes,
  isAccountLink,
  isStoryLink,
  parseXMediaInput,
  photoUrl,
  resolveXMediaDestination,
  smallestReadable,
  splitCaption,
  TELEGRAM_CAPTION_CHARS,
  xPostMessage,
} from '../../../shared/xMedia';
import { postSiteNames } from '../../../shared/linkSites/rows';
import type { XMediaDestination, XMediaInput } from '../../../shared/xMedia';
import { formatButtonImages, formatFlowButtons, formatMegabytes } from '../../../shared/ytdl';
import { postAudioInput, xAnalyzeInput } from '../../../shared/builtinFlows';
import { coverForChat, keepForChat } from '../../chatMedia';
import { countDownload } from '../../downloader/usage';
import { telegramCaptionLead } from '../../telegram/longMessage';
import { FlowUserError } from '../userError';
import { downloadsFolder } from './fileOps';
import { earlierCopy, type Delivered, type FetchPlan } from './mediaDelivery';
import { saveIntoFolder } from './savedDownloads';
import { forgetLinkedThread, postFileStem, readLinkedThread, readLinkedThreadCached, siteName } from './postReader';
import { readAccessOf } from './readAccess';
import { formatPostTime } from './xReader';
import { pickCover, pickMenuButtons, pickThumb, pickWindow } from './postPickMenu';
import { chooseVariant, downloadTo, fetchVariantTo, isLocked, mediaFileName, mediaSource, saveFolder, sizedVariants } from './postMediaFetch';
import { postAudio, postHasSound } from './postAudio';
import { fetchLineItem, lineNotes } from './xMediaLine';
import { chatLimitBytes, downloadLimitBytes, ytdlAccessFor } from './ytdlAccess';
import type { PostPicks, XMedia, XPost } from './xPosts';

async function fetchItems(
  plan: FetchPlan,
  media: XMedia[],
  signal: AbortSignal | undefined,
  chatLimitBytes: number | undefined,
): Promise<Delivered[]> {
  const together = new AbortController();
  const stopAll = (): void => together.abort();
  if (signal?.aborted) stopAll();
  else signal?.addEventListener('abort', stopAll, { once: true });
  let failure: { err: unknown } | undefined;
  try {
    const fetched = await Promise.allSettled(media.map((item, index) =>
      fetchItem(plan, media.length, item, index, together.signal, chatLimitBytes).catch((err: unknown) => {
        failure ??= { err };
        stopAll();
        throw err;
      })));
    if (failure) throw failure.err;
    return fetched.map((result) => (result as PromiseFulfilledResult<Delivered>).value);
  } finally {
    signal?.removeEventListener('abort', stopAll);
  }
}

async function fetchItem(
  plan: FetchPlan,
  count: number,
  item: XMedia,
  index: number,
  signal: AbortSignal,
  chatLimitBytes: number | undefined,
): Promise<Delivered> {
  const { post, site, stem, destination, jobDir, folder } = plan;
  if (destination === 'line') return fetchLineItem(plan, count, item, index, signal);
  const cap = destination === 'preview' ? null : destinationLimitBytes(destination, chatLimitBytes);
  if (item.kind === 'photo') {
    const size = destination === 'local' ? 'orig' : 'large';
    const url = photoUrl(item, size);
    const ext = path.extname(new URL(url).pathname) || '.jpg';
    const file = path.join(jobDir, mediaFileName(stem, index, count, ext));
    const source = mediaSource(site, post, index, `photo:${size}`, url);
    const earlier = await earlierCopy(source, folder, file);
    const bytes = earlier ? earlier.bytes : await downloadTo(url, file, cap, signal);
    return { target: earlier?.target ?? file, preview: '', kind: 'photo', bytes, source, ...(earlier?.reused ? { reused: true } : {}) };
  }
  const file = path.join(jobDir, mediaFileName(stem, index, count, '.mp4'));
  const variant = await chooseVariant(item, destination, signal, chatLimitBytes);
  const source = mediaSource(site, post, index, `${item.kind}:${variant.height}:${variant.bitrate}`, variant.url);
  const earlier = await earlierCopy(source, folder, file);
  const bytes = earlier ? earlier.bytes : await fetchVariantTo(variant, file, cap, signal);
  if (!earlier) sendLog(`⬇️ [Media] ${item.kind} ${variant.height}p ${formatMegabytes(bytes)} → ${path.basename(file)}`);
  return { target: earlier?.target ?? file, preview: item.image, kind: item.kind, bytes, source, ...(earlier?.reused ? { reused: true } : {}) };
}

async function keptAgain(file: string): Promise<string> {
  await recordDownloads([file]).catch(() => {});
  return file;
}

function readerUrl(raw: string | undefined): string {
  const choice = (raw ?? '').trim();
  if (choice.toLowerCase() !== 'auto') return choice;
  return autoGeminiReader(appConfig.byokInstances, appConfig.byokGroups);
}

async function readVideoContent(media: XMedia[], reader: string, signal?: AbortSignal): Promise<string> {
  const video = media.find((m) => m.kind !== 'photo');
  if (!video) return '';
  if (!reader) {
    sendLog('🎞️ [Media] No Gemini API key to watch the video — answering from the post text');
    return '';
  }
  const fetchable = (await sizedVariants(video, signal)).filter((v) => !isLocked(v));
  if (fetchable.length === 0) {
    sendLog('🎞️ [Media] The video answers only Yobi, not Gemini — answering from the post text');
    return '';
  }
  const readable = smallestReadable(fetchable, video.durationMs);
  if (!readable) {
    sendLog('🎞️ [Media] The video has no version under 15 MB for Gemini to fetch — answering from the post text');
    return '';
  }
  try {
    const reading = await describeVideoFile(reader, readable.url, signal);
    sendLog(`🎞️ [Media] Gemini read the video via "${reading.keyLabel}": ${reading.text.length} chars`);
    return reading.text;
  } catch (err) {
    if (signal?.aborted) throw err;
    sendLog(`⚠️ [Media] Gemini could not read the video: ${err instanceof Error ? err.message : String(err)}`);
    return '';
  }
}

function mediaKind(items: readonly Delivered[]): string {
  if (items.length === 0) return '';
  const kinds = new Set(items.map((i) => (i.kind === 'photo' ? 'photo' : 'video')));
  return kinds.size > 1 ? 'mixed' : [...kinds][0];
}

function menuCoverForChat(post: XPost, cover: string): Promise<string> {
  let name = '';
  try {
    name = path.basename(new URL(cover).pathname).slice(0, 80);
  } catch {
    return Promise.resolve('');
  }
  return coverForChat({ prefix: 'pick', id: `${post.id}-${name}`, url: cover, host: /(^|\.)(?:fbcdn\.net|cdninstagram\.com)$/i });
}

interface MenuPictures {
  media: string[];
  itemImages: Map<string, string>;
  album?: { from: number; to: number };
  shown?: string;
}

async function menuPictures(post: XPost, picks: PostPicks, destination: XMediaDestination): Promise<MenuPictures> {
  if (destination === 'lineSelf') return { media: [], itemImages: new Map() };
  if (picks.account) {
    const cover = pickCover(picks);
    if (destination !== 'preview') return { media: [cover].filter(Boolean), itemImages: new Map() };
    return { media: [], itemImages: new Map(), shown: cover ? await menuCoverForChat(post, cover) : '' };
  }
  const items = pickWindow(picks.items);
  const thumbs = items.map(pickThumb);
  const byInput = (images: string[]) => new Map(items.flatMap((item, index) => (images[index] ? [[item.link, images[index]] as const] : [])));
  if (destination === 'line') return { media: [], itemImages: byInput(thumbs) };
  const cached = await Promise.all(thumbs.map((thumb) => (thumb ? menuCoverForChat(post, thumb) : Promise.resolve(''))));
  if (destination === 'preview') return { media: [], itemImages: byInput(cached) };
  if (items.length > 1 && cached.every(Boolean)) {
    return { media: cached, itemImages: new Map(), album: { from: items[0].number, to: items[items.length - 1].number } };
  }
  return { media: [pickCover(picks)].filter(Boolean), itemImages: new Map() };
}

async function pickMenu(post: XPost, picks: PostPicks, destination: XMediaDestination): Promise<string> {
  const strings = getLangCache();
  const pictures = await menuPictures(post, picks, destination);
  const count = String(picks.items.length);
  const text = picks.account
    ? [post.text, t(strings, 'xMedia.profile.menu')].filter(Boolean).join('\n\n')
    : pictures.album
      ? t(strings, 'xMedia.story.menuAlbum', { count, from: String(pictures.album.from), to: String(pictures.album.to) })
      : t(strings, 'xMedia.story.menu', { count });
  const message = xPostMessage({ name: post.name, author: post.author, text, link: post.link });
  const buttons = pickMenuButtons(picks, post.media.length, strings, destination !== 'preview').map((button) => {
    const image = pictures.itemImages.get(button.input);
    return image ? { ...button, image } : button;
  });
  const shown = pictures.shown ?? '';
  sendLog(`🐦 [Media] ${picks.items.length} items to choose from — menu sent with ${pictures.album ? `an album of ${pictures.media.length}` : `${pictures.itemImages.size || (shown ? 1 : 0)} pictures`}, nothing downloaded`);
  const photos = pictures.media;
  return JSON.stringify({
    output: destination === 'preview' ? shown || message : photos.join('\n'),
    previews: '',
    count: String(photos.length || (shown ? 1 : 0)),
    kind: photos.length > 0 || shown ? 'photo' : '',
    message,
    caption: message,
    overflow: '',
    lead: message,
    rest: '',
    text: '',
    author: post.author ? `@${post.author}` : '',
    name: post.name,
    date: formatPostTime(post.createdAt),
    link: post.link,
    prompt: '',
    videoText: '',
    savedLocally: '0',
    chatMedia: shown,
    summary: '',
    notice: '',
    analyze: '',
    mp3: '',
    buttons: formatFlowButtons(buttons),
    buttonImages: formatButtonImages(buttons),
    title: '',
    card: '',
  });
}

export async function execXMedia(config: Record<string, string>, signal?: AbortSignal): Promise<string> {
  const raw = (config.input ?? '').trim();
  const input = parseXMediaInput(raw);
  if (!input) throw new FlowUserError('flow.error.xPostUrl', { url: raw }, `X media: no post link of a site it reads (${postSiteNames()}) in: ${raw}`);
  if (config.audio === 'mp3') return countDownload(input.source, signal, () => postAudio(input, config, signal));
  const done = await countDownload(input.prompt === '' ? input.source : null, signal, () => postMedia(input, config, signal), (r) => !r.menu);
  return done.json;
}

async function postMedia(
  input: XMediaInput,
  config: Record<string, string>,
  signal: AbortSignal | undefined,
): Promise<{ json: string; menu: boolean }> {
  const destination = resolveXMediaDestination(config.destination, config.__triggerPlatform);
  const site = siteName(input.source);
  sendLog(`🐦 [${site}] Media of ${input.id} → ${destination}`);
  const access = readAccessOf(config);
  const read = await readLinkedThreadCached(input, 'media', signal, access);
  let post = read.value.focal;
  let media = post.media.length > 0 ? post.media : post.quoteMedia;
  const forwarding = input.prompt === '';
  const account = isAccountLink(input);
  if (forwarding && post.picks && destination !== 'local') return { json: await pickMenu(post, post.picks, destination), menu: true };

  void cleanupYtdlJobs().catch(() => {});
  const jobDir = await createYtdlJobDir();
  try {
    const chatLimit = destination === 'telegram' || destination === 'lineSelf'
      ? chatLimitBytes(await ytdlAccessFor(config), destination)
      : undefined;
    const lineAccess = destination === 'line' ? await ytdlAccessFor(config) : null;
    const keptLimitBytes = lineAccess ? downloadLimitBytes(lineAccess, 'local') : null;
    const saves = destination === 'local' || destination === 'telegram' || destination === 'lineSelf';
    const planFor = (from: XPost, items: XMedia[]): FetchPlan => ({
      post: from,
      site: input.source,
      stem: postFileStem(input.source, from),
      destination,
      jobDir,
      folder: saves ? saveFolder(input, from, items.length, config.folder) : null,
      keptFolder: downloadsFolder(config.folder),
      keptLimitBytes,
    });
    let plan = planFor(post, media);
    const fetched = !forwarding ? [] : await fetchItems(plan, media, signal, chatLimit).catch(async (err: unknown) => {
      if (!read.cached || signal?.aborted || err instanceof FlowUserError) throw err;
      forgetLinkedThread(input, 'media', access);
      sendLog(`♻️ [${site}] The media of a kept read failed (${err instanceof Error ? err.message : String(err)}) — reading the post again`);
      post = (await readLinkedThread(input, 'media', signal, access)).focal;
      media = post.media.length > 0 ? post.media : post.quoteMedia;
      plan = planFor(post, media);
      return fetchItems(plan, media, signal, chatLimit);
    });
    let saved = fetched.filter((item) => item.target);
    if (destination === 'preview' && fetched.length > 0) {
      saved = [];
      for (const item of fetched) saved.push({ ...item, target: await keepForChat(item.target, path.basename(item.target)) });
    }
    if (plan.folder !== null && fetched.length > 0) {
      const { folder } = plan;
      saved = [];
      for (const item of fetched) {
        const target = item.reused ? await keptAgain(item.target) : await saveIntoFolder(item.target, folder, path.basename(item.target), item.source);
        saved.push({ ...item, target });
      }
      sendLog(`💾 [${site}] Saved ${saved.length} file(s) to ${folder}`);
    }
    const kept: string[] = [];
    for (const item of fetched) {
      if (!item.kept) continue;
      kept.push(item.reused ? await keptAgain(item.kept) : await saveIntoFolder(item.kept, plan.keptFolder, path.basename(item.kept), item.source));
    }
    const videoText = forwarding ? '' : await readVideoContent(media, readerUrl(config.reader), signal);
    const strings = getLangCache();
    const words = post.preview ? [post.text, t(strings, 'xMedia.notice.preview', { site })].filter(Boolean).join('\n\n') : post.text;
    const parts = { name: post.name, author: post.author, text: words, link: post.link, heading: post.heading };
    const split = splitCaption(parts, destination, saved.length > 0);
    const opening = split.overflow ? telegramCaptionLead(parts, TELEGRAM_CAPTION_CHARS) : { lead: split.caption, rest: '' };
    const notes = lineAccess ? lineNotes(fetched, kept, { site, showPath: lineAccess.showPath, keptLimitBytes }) : '';
    const whole = split.overflow && !opening.rest ? { caption: opening.lead, overflow: '' } : split;
    const caption = [whole.caption, notes].filter(Boolean).join('\n\n');
    const { overflow } = whole;
    const summary = destination === 'local' && saved.length > 0
      ? t(strings, 'xMedia.summary.saved', { count: String(saved.length), folder: `\`${path.dirname(saved[0].target)}\`` })
      : '';
    const json = JSON.stringify({
      output: saved.map((i) => i.target).join('\n'),
      previews: saved.map((i) => i.preview).join('\n'),
      count: String(saved.length),
      kind: mediaKind(saved),
      message: xPostMessage(parts),
      caption,
      overflow,
      lead: opening.rest ? opening.lead : caption,
      rest: opening.rest,
      text: post.text,
      author: post.author ? `@${post.author}` : '',
      name: post.name,
      date: formatPostTime(post.createdAt),
      link: post.link,
      prompt: input.prompt,
      videoText,
      savedLocally: destination === 'local' && saved.length > 0 ? '1' : '0',
      chatMedia: destination === 'preview' ? saved.map((i) => i.target).join('\n') : '',
      summary,
      notice: media.length === 0 ? t(strings, 'xMedia.notice.none') : '',
      analyze: isStoryLink(input) || account ? '' : xAnalyzeInput(post.link),
      mp3: forwarding && postHasSound(media) && (!account || destination === 'preview')
        ? postAudioInput(account || isStoryLink(input) ? input.url : post.link)
        : '',
      buttons: account && destination !== 'preview'
        ? formatFlowButtons([{ label: t(strings, 'x.analyze.account'), input: xAnalyzeInput(post.link) }])
        : '',
      buttonImages: '',
      title: post.title || post.card?.title || '',
      card: post.card && post.heading ? JSON.stringify({ ...post.card, h: post.heading }) : '',
    });
    return { json, menu: false };
  } finally {
    await removeYtdlJobDir(jobDir).catch(() => {});
  }
}
