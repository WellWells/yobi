const HOST_RE = /^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/;

const POST_ID = '\\d{15,20}';

const POST_PATH = new RegExp(`^/posts/((?:(?:[\\w.-]|%[89A-Fa-f][\\dA-Fa-f])*[-_])?(?:activity|ugcPost|share)-(${POST_ID})-[\\w-]{2,8})/?$`);

const URN_PATH = new RegExp(`^/(?:embed/)?feed/update/urn:li:(activity|ugcPost|share):(${POST_ID})/?$`, 'i');

const URN_KINDS: Readonly<Record<string, string>> = { activity: 'activity', ugcpost: 'ugcPost', share: 'share' };

export interface LinkedInLink {
  id: string;
  author: string;
  url: string;
}

export function isLinkedInHost(host: string): boolean {
  return HOST_RE.test(host.toLowerCase());
}

export function parseLinkedInUrl(raw: string): LinkedInLink | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !isLinkedInHost(url.hostname)) return null;
  const post = POST_PATH.exec(url.pathname);
  if (post) return { id: post[2], author: '', url: `https://www.linkedin.com/posts/${post[1]}` };
  const urn = URN_PATH.exec(url.pathname.replace(/%3A/gi, ':'));
  if (!urn) return null;
  return { id: urn[2], author: '', url: `https://www.linkedin.com/feed/update/urn:li:${URN_KINDS[urn[1].toLowerCase()]}:${urn[2]}` };
}
