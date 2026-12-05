const WEB_HOSTS = new Set(['weibo.com', 'www.weibo.com']);
const MOBILE_HOSTS = new Set(['m.weibo.cn']);
const VIDEO_HOST = 'video.weibo.com';
const SHARE_HOST = 'share.api.weibo.cn';

const MID = '\\d{15,17}';
const BID = '(?=[0-9A-Za-z]*[A-Za-z])[0-9A-Za-z]{8,10}';
const POST_ID = `${MID}|${BID}`;
const UID = '\\d{5,11}';
const VIDEO_TYPE = '1034';

const WEB_POST = new RegExp(`^/(${UID})/(${POST_ID})/?$`);
const DETAIL_POST = new RegExp(`^/(?:detail|status)/(${POST_ID})/?$`);
const TV_SHOW = new RegExp(`^/tv/show/${VIDEO_TYPE}:(\\d{10,20})/?$`);
const VIDEO_FID = new RegExp(`^${VIDEO_TYPE}:(\\d{10,20})$`);
const SHARE_PAGE = new RegExp(`^/share/\\d+,(${MID})\\.html$`);

export type WeiboLink =
  | { kind: 'post'; id: string; author: string; url: string }
  | { kind: 'video'; id: string; author: ''; url: string };

export function weiboPostUrl(id: string, uid = ''): string {
  return uid ? `https://weibo.com/${uid}/${id}` : `https://m.weibo.cn/status/${id}`;
}

export function weiboVideoUrl(id: string): string {
  return `https://weibo.com/tv/show/${VIDEO_TYPE}:${id}`;
}

export function weiboVideoObjectId(id: string): string {
  return `${VIDEO_TYPE}:${id}`;
}

function post(id: string, uid: string): WeiboLink {
  return { kind: 'post', id, author: uid, url: weiboPostUrl(id, uid) };
}

function video(id: string): WeiboLink {
  return { kind: 'video', id, author: '', url: weiboVideoUrl(id) };
}

export function parseWeiboUrl(raw: string): WeiboLink | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const { pathname } = url;
  if (host === VIDEO_HOST) {
    if (!/^\/show\/?$/.test(pathname)) return null;
    const id = VIDEO_FID.exec(url.searchParams.get('fid') ?? '')?.[1];
    return id ? video(id) : null;
  }
  if (host === SHARE_HOST) {
    const id = SHARE_PAGE.exec(pathname)?.[1];
    return id ? post(id, '') : null;
  }
  if (!WEB_HOSTS.has(host) && !MOBILE_HOSTS.has(host)) return null;
  const tv = WEB_HOSTS.has(host) ? TV_SHOW.exec(pathname)?.[1] : undefined;
  if (tv) return video(tv);
  const detail = DETAIL_POST.exec(pathname)?.[1];
  if (detail) return post(detail, '');
  const found = WEB_POST.exec(pathname);
  return found ? post(found[2], found[1]) : null;
}
