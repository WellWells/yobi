import { decodeHtmlEntities } from '../../htmlEntities';
import { truthSocialPostUrl } from '../../../shared/linkSites/truthSocialLinks';
import { num, obj, str, type Json } from './jsonPick';
import { isStatus, quoteBlock, statusAudience, statusCreatedAt, statusImage, statusMedia } from './mastodonStatus';
import { combineAudience } from './postAudience';
import type { XPost } from './xPosts';

/*
 * Parsing a post Truth Social's API answers a visitor (`/api/v1/statuses/<id>`), the shape of
 * Mastodon's, which the site is built on (`mastodonStatus.ts`). Its text is HTML; a ReTruth wraps the post it shares in
 * `reblog`; a quote carries the quoted post in `quote` and names it again at the end of its own text.
 */

/** Truth Social's own hosts, where its media live (`static-assets-1.truthsocial.com`). */
export function isTruthSocialMediaHost(host: string): boolean {
  return /(?:^|\.)truthsocial\.com$/i.test(host);
}

/** An https URL on a Truth Social host; "" for anything else. */
function mediaUrl(value: unknown): string {
  const raw = str(value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return isTruthSocialMediaHost(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

/**
 * A post's HTML as the text it shows: paragraphs and line breaks kept, a mention as "@name", a long
 * link whole (the site hides its ends in `invisible` spans), and the "RT: <link>" a quote ends with
 * dropped — the quoted post follows the text on its own.
 */
export function truthSocialText(html: string): string {
  const text = html
    .replace(/<span class="quote-inline">[\s\S]*?<\/span>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(text).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The text a post shows: its content warning, when it has one, before its words. */
function postText(status: Json): string {
  const warning = str(status.spoiler_text).trim();
  const text = truthSocialText(str(status.content));
  return [warning, text].filter(Boolean).join('\n\n');
}

function account(status: Json): { acct: string; name: string } {
  const owner = obj(status.account);
  const acct = str(owner?.acct) || str(owner?.username);
  return { acct, name: str(owner?.display_name) || acct };
}

function postLink(status: Json): string {
  return truthSocialPostUrl(str(status.id), account(status).acct);
}

/** The post a quote names, under its own text: "> name: text", or its link when it has no words. */
function quoted(original: Json): string {
  const { name } = account(original);
  return quoteBlock(name, postText(original) || postLink(original));
}

/**
 * The post the API answers. A ReTruth is read as the post it shares (`isRepost`), under that post's
 * author and link. A quote has the quoted post under its own text, its media in `quoteMedia`.
 */
export function truthSocialPost(answer: Json): XPost {
  const shared = obj(answer.reblog);
  const status = shared ?? answer;
  const quote = obj(status.quote);
  const media = statusMedia(status, mediaUrl);
  const quoteMedia = quote ? statusMedia(quote, mediaUrl) : [];
  const { acct, name } = account(status);
  return {
    id: str(status.id),
    author: acct,
    name,
    createdAt: statusCreatedAt(status),
    text: [postText(status), quote ? quoted(quote) : ''].filter(Boolean).join('\n\n'),
    link: postLink(status),
    image: statusImage(media, quoteMedia, status, mediaUrl),
    replyCount: num(status.replies_count),
    likeCount: num(status.favourites_count),
    inReplyTo: str(status.in_reply_to_id),
    isRepost: shared !== undefined,
    media,
    quoteMedia,
    audience: combineAudience((quote ? [status, quote] : [status]).map(statusAudience)),
  };
}

/** Whether an API answer is a post at all. */
export function isTruthSocialPost(answer: Json): boolean {
  return isStatus(answer);
}
