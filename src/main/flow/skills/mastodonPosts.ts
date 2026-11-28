import { isMastodonAccount, isMastodonMediaUrl, mastodonPostId, mastodonPostUrl } from '../../../shared/linkSites/mastodonLinks';
import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, num, obj, str, type Json } from './jsonPick';
import { isStatus, quoteBlock, statusAudience, statusCreatedAt, statusImage, statusMedia, type MediaUrl } from './mastodonStatus';
import { combineAudience } from './postAudience';
import type { XPost } from './xPosts';

/*
 * Parsing the statuses a Mastodon server's API answers a visitor. `url`, `uri` and `account.url`
 * are chosen by the author's own server, which can be anyone's (a bot's point at another site), so
 * links are rebuilt on the server that was read; files are taken from that server's own hosts only.
 */

/** Where a server sends a copy it has not kept: an address that only redirects (`mastodonReader.ts`). */
const PROXY_PATH = '/media_proxy/';

/** A server's own file address; "" for anything else. */
function mediaUrlOn(server: string): MediaUrl {
  return (value) => {
    const url = serverUrl(server, value);
    return url && !url.pathname.startsWith(PROXY_PATH) ? url.toString() : '';
  };
}

function serverUrl(server: string, value: unknown): URL | null {
  const raw = str(value).trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return isMastodonMediaUrl(server, url) ? url : null;
  } catch {
    return null;
  }
}

/** Whether a file address is the server's redirect to a copy it fetches first. */
export function isProxiedMedia(server: string, value: unknown): boolean {
  const url = serverUrl(server, value);
  return url?.hostname === server && url.pathname.startsWith(PROXY_PATH);
}

/** The file an address redirected to, when the server's own; "" otherwise. */
export function storedMediaUrl(server: string, value: unknown): string {
  return mediaUrlOn(server)(value);
}

/** Marks the end of an address Yobi wrote, until it is known what follows it. */
const ADDRESS_END = '\u0000';

/** An address as it is compared: without its scheme, its ending slash and the mark of a cut one. */
function bareAddress(address: string): string {
  return address.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/(?:\.{3}|…)$/, '').replace(/\/$/, '').toLowerCase();
}

/**
 * A link as text. Mastodon's own words are the whole address; those of other software are a name
 * for it or a cut one (a Bluesky bridge, WordPress, Friendica), and the address would be lost.
 * A mention and a tag stay words.
 */
function linkText(attributes: string, inner: string): string {
  const href = /\bhref="(https?:\/\/[^"\s]+)"/i.exec(attributes)?.[1];
  const words = inner.replace(/<[^>]*>/g, '').trim();
  if (!href || !words || words === href) return inner;
  if (/^[@#]/.test(words) || /\b(?:class="[^"]*\b(?:mention|hashtag)\b|rel="[^"]*\btag\b)/i.test(attributes)) return inner;
  const shown = bareAddress(words);
  if (/^https?:\/\//i.test(words) && shown === bareAddress(href)) return inner;
  const isAddress = shown.includes('.') && bareAddress(href).startsWith(shown);
  return `${isAddress ? '' : `${inner.trim()} `}${href}${ADDRESS_END}`;
}

/**
 * A post's HTML as the text it shows: paragraphs, line breaks and list items kept, a mention as
 * "@name", a link whole (the site hides its ends in `invisible` spans). `dropQuoteLine` cuts
 * the "RE: <link>" paragraph of a quote whose post follows the text on its own.
 */
export function mastodonText(html: string, dropQuoteLine = false): string {
  const text = (dropQuoteLine ? html.replace(/<(p|span) class="quote-inline">[\s\S]*?<\/\1>/gi, '') : html)
    .replace(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi, (_link, attributes: string, inner: string) => linkText(attributes, inner))
    .replace(/<br\s*\/?>/gi, '\n')
    // A list item's text stands on its dash's line, though some servers wrap it in a paragraph.
    .replace(/(?:<\/p>\s*)?<\/li>\s*/gi, '')
    .replace(/<li(?:\s[^>]*)?>\s*(?:<p(?:\s[^>]*)?>)?\s*/gi, '\n- ')
    .replace(/<\/(?:p|ul|ol|blockquote|pre|h[1-6])>/gi, '\n\n')
    .replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(text)
    // The next word would be read as part of the address.
    .replaceAll(new RegExp(`${ADDRESS_END}(?=[^\\s.,!?;:)\\]}'"])`, 'g'), ' ')
    .replaceAll(ADDRESS_END, '')
    .replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** A poll's choices under the post, each with its votes once the server tells them. */
function pollText(status: Json): string {
  return arr(obj(status.poll)?.options).flatMap((raw) => {
    const option = obj(raw);
    const title = str(option?.title).trim();
    if (!title) return [];
    const votes = option?.votes_count;
    return [`- ${title}${typeof votes === 'number' ? ` (${votes})` : ''}`];
  }).join('\n');
}

/** The quoted post, when its author lets it be shown in this one. */
export function acceptedQuote(status: Json): Json | undefined {
  const quote = obj(status.quote);
  const quoted = obj(quote?.quoted_status);
  return str(quote?.state) === 'accepted' && quoted && isStatus(quoted) ? quoted : undefined;
}

/**
 * The text a post shows: its content warning before its words, a poll after them. `dropQuoteLine`
 * when the post it quotes follows: a quoted post's own quote does not, so its link stays.
 */
function postText(status: Json, dropQuoteLine: boolean): string {
  const text = mastodonText(str(status.content), dropQuoteLine);
  return [str(status.spoiler_text).trim(), text, pollText(status)].filter(Boolean).join('\n\n');
}

/** Who wrote it; `acct` is "" when it is not one a link can carry, and the name still says who. */
function account(status: Json): { acct: string; name: string } {
  const owner = obj(status.account);
  const raw = str(owner?.acct) || str(owner?.username);
  return { acct: isMastodonAccount(raw) ? raw : '', name: str(owner?.display_name).trim() || raw };
}

function postLink(status: Json, server: string): string {
  return mastodonPostUrl(server, str(status.id), account(status).acct);
}

/** The status an answer is about: the one a boost shares, else itself. */
export function sharedStatus(answer: Json): Json {
  const shared = obj(answer.reblog);
  return shared && isStatus(shared) ? shared : answer;
}

/**
 * The post the server answers. A boost is read as the post it shares (`isRepost`), under that
 * post's author and link. A quote has the quoted post under its own text, its media in `quoteMedia`.
 */
export function mastodonPost(answer: Json, server: string): XPost {
  const status = sharedStatus(answer);
  const quote = acceptedQuote(status);
  const mediaUrl = mediaUrlOn(server);
  const media = statusMedia(status, mediaUrl);
  const quoteMedia = quote ? statusMedia(quote, mediaUrl) : [];
  const { acct, name } = account(status);
  const parent = str(status.in_reply_to_id);
  const quoted = quote ? quoteBlock(account(quote).name, postText(quote, false) || postLink(quote, server)) : '';
  return {
    id: mastodonPostId(server, str(status.id)),
    author: acct,
    name,
    createdAt: statusCreatedAt(status),
    text: [postText(status, quote !== undefined), quoted].filter(Boolean).join('\n\n'),
    link: postLink(status, server),
    image: statusImage(media, quoteMedia, status, mediaUrl),
    replyCount: num(status.replies_count),
    likeCount: num(status.favourites_count),
    inReplyTo: parent ? mastodonPostId(server, parent) : '',
    isRepost: status !== answer,
    media,
    quoteMedia,
    audience: combineAudience((quote ? [status, quote] : [status]).map(statusAudience)),
  };
}

/**
 * The replies under a post (`context`'s `descendants`, depth first and 60 at most for a visitor):
 * the direct ones first, in the server's order, then the replies to those. One with no words says
 * nothing here, and one not shown to everyone is not taken.
 */
export function mastodonReplies(context: Json, statusId: string, server: string): XPost[] {
  const statuses = arr(context.descendants).flatMap((raw) => {
    const status = obj(raw);
    return status && isStatus(status) && statusAudience(status) === 'public' ? [status] : [];
  });
  const isDirect = (status: Json): boolean => str(status.in_reply_to_id) === statusId;
  return [...statuses.filter(isDirect), ...statuses.filter((status) => !isDirect(status))]
    .map((status) => mastodonPost(status, server))
    .filter((post) => post.text !== '');
}
