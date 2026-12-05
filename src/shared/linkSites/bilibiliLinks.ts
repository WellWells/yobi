export const BILIBILI_SHARE_TITLE = /【[^【】\r\n]*?(?:哔哩哔哩|嗶哩嗶哩|bilibili)(?:_bilibili)?\s*】/i;

const VIDEO_HOSTS = new Set(['bilibili.com', 'www.bilibili.com', 'm.bilibili.com']);
const SHORT_HOSTS = new Set(['b23.tv', 'www.b23.tv']);

const BV_ID = /^BV1[1-9A-HJ-NP-Za-km-z]{9}$/;
const VIDEO_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?video\/(BV1[1-9A-HJ-NP-Za-km-z]{9}|av\d{1,16})\/?$/i;
const SHORT_PATH = /^\/([A-Za-z0-9]{4,16})\/?$/;
const MAX_PART = 1_000;

export type BilibiliLink =
  | { kind: 'video'; id: string; part: number; url: string }
  | { kind: 'short'; id: string; url: string };

export function bilibiliVideoUrl(id: string, part = 1): string {
  return `https://www.bilibili.com/video/${id}/${part > 1 ? `?p=${part}` : ''}`;
}

function normalizeId(raw: string): string {
  return BV_ID.test(raw) ? raw : raw.toLowerCase();
}

function partOf(url: URL): number {
  const raw = url.searchParams.get('p') ?? '';
  if (!/^\d{1,4}$/.test(raw)) return 1;
  const part = Number(raw);
  return part >= 1 && part <= MAX_PART ? part : 1;
}

export function parseBilibiliUrl(text: string): BilibiliLink | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (SHORT_HOSTS.has(host)) {
    const code = SHORT_PATH.exec(url.pathname)?.[1];
    return code ? { kind: 'short', id: code, url: `https://b23.tv/${code}` } : null;
  }
  if (!VIDEO_HOSTS.has(host)) return null;
  const raw = VIDEO_PATH.exec(url.pathname)?.[1];
  if (!raw) return null;
  const id = normalizeId(raw);
  const part = partOf(url);
  return { kind: 'video', id, part, url: bilibiliVideoUrl(id, part) };
}

export interface BilibiliListLink {
  id: string;
  url: string;
}

const LIST_PATH = /^\/(list|medialist\/(?:play|detail))\/([\w-]{1,40})\/?$/i;
const SPACE_LIST_PATH = /^\/(\d{1,20})\/lists\/(\d{1,20})\/?$/;
const SPACE_CHANNEL_PATH = /^\/(\d{1,20})\/channel\/(collectiondetail|seriesdetail)\/?$/i;
const SPACE_HOST = 'space.bilibili.com';

export function parseBilibiliListUrl(text: string): BilibiliListLink | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (VIDEO_HOSTS.has(host)) {
    const found = LIST_PATH.exec(url.pathname);
    if (!found) return null;
    const page = found[1].toLowerCase();
    return { id: found[2], url: `https://www.bilibili.com/${page}/${found[2]}` };
  }
  if (host !== SPACE_HOST) return null;
  const list = SPACE_LIST_PATH.exec(url.pathname);
  if (list) return { id: list[2], url: `https://${SPACE_HOST}/${list[1]}/lists/${list[2]}` };
  const channel = SPACE_CHANNEL_PATH.exec(url.pathname);
  const sid = url.searchParams.get('sid') ?? '';
  if (!channel || !/^\d{1,20}$/.test(sid)) return null;
  return { id: sid, url: `https://${SPACE_HOST}/${channel[1]}/channel/${channel[2].toLowerCase()}?sid=${sid}` };
}

export function bilibiliListVideoId(text: string): string | null {
  if (!parseBilibiliListUrl(text)) return null;
  const url = new URL(text.trim());
  if (!VIDEO_HOSTS.has(url.hostname.toLowerCase())) return null;
  const bvid = url.searchParams.get('bvid') ?? '';
  return BV_ID.test(bvid) ? bvid : null;
}

export function parseResolvedBilibiliUrl(location: string): Extract<BilibiliLink, { kind: 'video' }> | null {
  const link = parseBilibiliUrl(location);
  return link?.kind === 'video' ? link : null;
}
