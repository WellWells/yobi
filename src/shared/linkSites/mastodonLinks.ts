/*
 * Mastodon post links, on a fixed table of servers. Any address can run this software, so a link's
 * shape proves nothing: a server not in the table is never asked and its link is read as a page.
 *
 * The same number names different posts on different servers, so a post's id carries its server
 * (`mastodon.social/117466985005297414`). The server's API takes the number alone and ignores the
 * account in the path; query parameters are dropped and the link is rebuilt from its parts.
 */

/**
 * Each server and where its files live besides its own host: a host, or `host/segment` on storage
 * shared by many sites, where the first path segment is the server's own.
 */
const SERVERS: ReadonlyMap<string, string> = new Map(Object.entries({
  'mastodon.social': 'files.mastodon.social',
  'mastodon.online': 'files.mastodon.online',
  'mstdn.social': 'media.mstdn.social',
  'mstdn.jp': 'img.mstdn.jp',
  'fosstodon.org': 'cdn.fosstodon.org',
  'hachyderm.io': 'media.hachyderm.io',
  'infosec.exchange': 'media.infosec.exchange',
  'techhub.social': 'files.techhub.social',
  'mas.to': 'media.mas.to',
  'mastodon.world': 's3.eu-central-2.wasabisys.com/mastodonworld',
  'pawoo.net': 'img.pawoo.net',
  'mstdn.ca': 'cdn.mstdn.ca',
  'g0v.social': 'objects.g0v.social',
  'mastodon.gamedev.place': 'cdn.masto.host/mastodongamedevplace',
  'mastodon.art': 'cdn.masto.host/mastodonart',
  'social.vivaldi.net': 'social-cdn.vivaldi.net',
  'chaos.social': 'assets.chaos.social',
  'troet.cafe': 'media.troet.cafe',
  'universeodon.com': 'media.universeodon.com',
  'mastodonapp.uk': 'files.mastodonapp.uk',
  'c.im': 's3.c.im',
  'sfba.social': 'files.sfba.social',
  'mamot.fr': 'static.mamot.fr',
  'kolektiva.social': '',
  'tech.lgbt': 'media.tech.lgbt',
  'ioc.exchange': 'files.ioc.exchange',
  'aus.social': 'mediacdn.aus.social',
  'masto.ai': 's3.masto.ai',
  'flipboard.social': 'm-cdn.flipboard.social',
  'mastodon.nl': '',
  'norden.social': 'media.norden.social',
  'alive.bar': 'bucket.alive.bar',
  'm.cmx.im': 's3.cmx.im',
  'o3o.ca': 'cdn.o3o.ca',
  'ec.social-network.europa.eu': '',
  'mastodon.cloud': 'media.mastodon.cloud',
  'mastodon.scot': 'media.mastodon.scot',
  'social.tchncs.de': 'f2.tchncs.de',
  'piaille.fr': 'static.piaille.fr',
  'beige.party': 'media.beige.party',
}));

/** An account name, and the server it lives on when that is another one. */
const ACCOUNT = '[A-Za-z0-9_](?:[\\w.-]{0,60}\\w)?';
const HOST = '[A-Za-z0-9](?:[A-Za-z0-9.-]{0,250}[A-Za-z0-9])?';
/** A status id: 17 or 18 digits since 2017, a running number before. */
const STATUS_ID = '\\d{1,20}';

const ACCT_RE = new RegExp(`^${ACCOUNT}(?:@${HOST})?$`);

/** Every form of a post's address; the first group is the account, empty where the form names none. */
const POST_PATHS = [
  // The share link, the old web client's, the deck's and the embed's.
  new RegExp(`^/(?:(?:web|deck)/)?@(${ACCOUNT}(?:@${HOST})?)/(${STATUS_ID})(?:/embed)?/?$`),
  // The federation address; a boost's ends in /activity.
  new RegExp(`^/users/(${ACCOUNT})/statuses/(${STATUS_ID})(?:/activity)?/?$`),
  // Newer servers' federation address, and the old client's without a name.
  new RegExp(`^/(?:ap/users/\\d{1,20}|web)/()statuses/(${STATUS_ID})(?:/activity)?/?$`),
];

export interface MastodonLink {
  /** `<server>/<status id>`. */
  id: string;
  /** The account the link names, without the "@"; "" when the form names none. */
  author: string;
  url: string;
  server: string;
  /** The status id the server's API takes. */
  statusId: string;
}

/** A post's id across servers. */
export function mastodonPostId(server: string, statusId: string): string {
  return `${server}/${statusId}`;
}

/** Whether a name is an account the way a link writes it (`name`, `name@server`). */
export function isMastodonAccount(acct: string): boolean {
  return ACCT_RE.test(acct);
}

/** A post's link on the server it was read from; without a name a link can carry, by its id alone. */
export function mastodonPostUrl(server: string, statusId: string, acct: string): string {
  return isMastodonAccount(acct) ? `https://${server}/@${acct}/${statusId}` : `https://${server}/web/statuses/${statusId}`;
}

/** Whether an address is on the server itself or where the table says it keeps its files. */
export function isMastodonMediaUrl(server: string, url: URL): boolean {
  const storage = SERVERS.get(server);
  if (storage === undefined) return false;
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  if (url.hostname === server) return true;
  const [host, segment] = storage.split('/');
  return host !== '' && url.hostname === host && (!segment || url.pathname.startsWith(`/${segment}/`));
}

/**
 * A Mastodon post link on a server of the table; null for anything else. http(s) with no user,
 * password or port; the scheme may be left out, as every post row takes it.
 */
export function parseMastodonUrl(raw: string): MastodonLink | null {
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
  const server = url.hostname;
  if (!SERVERS.has(server)) return null;
  for (const pattern of POST_PATHS) {
    const found = pattern.exec(url.pathname);
    if (!found) continue;
    const [, author, statusId] = found;
    return { id: mastodonPostId(server, statusId), author, url: mastodonPostUrl(server, statusId, author), server, statusId };
  }
  return null;
}
