/*
 * LinkedIn post links: the address bar's and the share button's `/posts/<words>-activity-<id>-<code>`
 * (a post is called `activity`, `ugcPost` or `share`), and the address the site names a post by,
 * `/feed/update/urn:li:<kind>:<id>`, which an embedded post loads too. Any country's host
 * (`de.linkedin.com`) shows the same post.
 *
 * Articles (`/pulse/`), profiles, companies, jobs and events are not posts, and `lnkd.in` usually
 * leads off LinkedIn: such a link reaches the agent like any other.
 */

/** linkedin.com, www., or a country's two-letter host. */
const HOST_RE = /^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/;

/** Nineteen digits today; room on both sides. */
const POST_ID = '\\d{15,20}';

/**
 * The whole segment is kept: its words and code cannot be rebuilt from the id. A letter of another
 * script is percent-encoded; an encoded "/" or any other ASCII is never part of a post's address.
 */
const POST_PATH = new RegExp(`^/posts/((?:(?:[\\w.-]|%[89A-Fa-f][\\dA-Fa-f])*[-_])?(?:activity|ugcPost|share)-(${POST_ID})-[\\w-]{2,8})/?$`);

const URN_PATH = new RegExp(`^/(?:embed/)?feed/update/urn:li:(activity|ugcPost|share):(${POST_ID})/?$`, 'i');

const URN_KINDS: Readonly<Record<string, string>> = { activity: 'activity', ugcpost: 'ugcPost', share: 'share' };

export interface LinkedInLink {
  id: string;
  /** Always "": an account's name may end in "_2", so the words before the post's do not say it. */
  author: string;
  url: string;
}

/** Whether a host is LinkedIn's own site. */
export function isLinkedInHost(host: string): boolean {
  return HOST_RE.test(host.toLowerCase());
}

/**
 * A LinkedIn post link; null for anything else. http(s) with no user, password or port; the scheme
 * may be left out, as every post row takes it. The query (`?trk=`, `?utm_…`) is dropped.
 */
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
