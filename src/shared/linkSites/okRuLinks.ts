const HOSTS = new Set(['ok.ru', 'www.ok.ru', 'm.ok.ru']);

const ID = '\\d{6,20}';
const SHORT_NAME = '[A-Za-z0-9][A-Za-z0-9._-]{1,49}';

const TOPIC = new RegExp(`^/(group/\\d{3,20}|${SHORT_NAME})/topic/(${ID})/?$`);
const NOTE = new RegExp(`^/(profile/\\d{3,20}|${SHORT_NAME})/statuses/(${ID})/?$`);
const VIDEO = new RegExp(`^/(?:video|videoembed)/(${ID})/?$`);

const RESERVED = new Set(['group', 'profile', 'video', 'videoembed', 'live', 'dk']);

export interface OkRuLink {
  id: string;
  author: string;
  url: string;
}

export function isOkRuHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

export function okRuVideoUrl(videoId: string): string {
  return `https://ok.ru/video/${videoId}`;
}

export function parseOkRuUrl(raw: string): OkRuLink | null {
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
  if (!isOkRuHost(url.hostname)) return null;

  const video = VIDEO.exec(url.pathname);
  if (video) return { id: `video-${video[1]}`, author: '', url: okRuVideoUrl(video[1]) };
  const note = NOTE.exec(url.pathname);
  if (note && !RESERVED.has(note[1].toLowerCase())) return { id: `status-${note[2]}`, author: '', url: `https://ok.ru/${note[1]}/statuses/${note[2]}` };
  const topic = TOPIC.exec(url.pathname);
  if (topic && !RESERVED.has(topic[1].toLowerCase())) {
    return { id: `topic-${topic[2]}`, author: '', url: `https://ok.ru/${topic[1]}/topic/${topic[2]}` };
  }
  return null;
}
