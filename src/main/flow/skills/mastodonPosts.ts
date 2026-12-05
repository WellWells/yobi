import { isMastodonAccount, isMastodonMediaUrl, mastodonPostId, mastodonPostUrl } from '../../../shared/linkSites/mastodonLinks';
import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, num, obj, str, type Json } from './jsonPick';
import { isStatus, quoteBlock, statusAudience, statusCreatedAt, statusImage, statusMedia, type MediaUrl } from './mastodonStatus';
import { combineAudience } from './postAudience';
import type { XPost } from './xPosts';

const PROXY_PATH = '/media_proxy/';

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

export function isProxiedMedia(server: string, value: unknown): boolean {
  const url = serverUrl(server, value);
  return url?.hostname === server && url.pathname.startsWith(PROXY_PATH);
}

export function storedMediaUrl(server: string, value: unknown): string {
  return mediaUrlOn(server)(value);
}

const ADDRESS_END = '\u0000';

function bareAddress(address: string): string {
  return address.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/(?:\.{3}|…)$/, '').replace(/\/$/, '').toLowerCase();
}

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

export function mastodonText(html: string, dropQuoteLine = false): string {
  const text = (dropQuoteLine ? html.replace(/<(p|span) class="quote-inline">[\s\S]*?<\/\1>/gi, '') : html)
    .replace(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi, (_link, attributes: string, inner: string) => linkText(attributes, inner))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/(?:<\/p>\s*)?<\/li>\s*/gi, '')
    .replace(/<li(?:\s[^>]*)?>\s*(?:<p(?:\s[^>]*)?>)?\s*/gi, '\n- ')
    .replace(/<\/(?:p|ul|ol|blockquote|pre|h[1-6])>/gi, '\n\n')
    .replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(text)
    .replaceAll(new RegExp(`${ADDRESS_END}(?=[^\\s.,!?;:)\\]}'"])`, 'g'), ' ')
    .replaceAll(ADDRESS_END, '')
    .replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

function pollText(status: Json): string {
  return arr(obj(status.poll)?.options).flatMap((raw) => {
    const option = obj(raw);
    const title = str(option?.title).trim();
    if (!title) return [];
    const votes = option?.votes_count;
    return [`- ${title}${typeof votes === 'number' ? ` (${votes})` : ''}`];
  }).join('\n');
}

export function acceptedQuote(status: Json): Json | undefined {
  const quote = obj(status.quote);
  const quoted = obj(quote?.quoted_status);
  return str(quote?.state) === 'accepted' && quoted && isStatus(quoted) ? quoted : undefined;
}

function postText(status: Json, dropQuoteLine: boolean): string {
  const text = mastodonText(str(status.content), dropQuoteLine);
  return [str(status.spoiler_text).trim(), text, pollText(status)].filter(Boolean).join('\n\n');
}

function account(status: Json): { acct: string; name: string } {
  const owner = obj(status.account);
  const raw = str(owner?.acct) || str(owner?.username);
  return { acct: isMastodonAccount(raw) ? raw : '', name: str(owner?.display_name).trim() || raw };
}

function postLink(status: Json, server: string): string {
  return mastodonPostUrl(server, str(status.id), account(status).acct);
}

export function sharedStatus(answer: Json): Json {
  const shared = obj(answer.reblog);
  return shared && isStatus(shared) ? shared : answer;
}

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
