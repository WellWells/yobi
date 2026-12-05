import { decodeHtmlEntities } from '../../htmlEntities';
import { truthSocialPostUrl } from '../../../shared/linkSites/truthSocialLinks';
import { num, obj, str, type Json } from './jsonPick';
import { isStatus, quoteBlock, statusAudience, statusCreatedAt, statusImage, statusMedia } from './mastodonStatus';
import { combineAudience } from './postAudience';
import type { XPost } from './xPosts';

export function isTruthSocialMediaHost(host: string): boolean {
  return /(?:^|\.)truthsocial\.com$/i.test(host);
}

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

export function truthSocialText(html: string): string {
  const text = html
    .replace(/<span class="quote-inline">[\s\S]*?<\/span>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '');
  return decodeHtmlEntities(text).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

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

function quoted(original: Json): string {
  const { name } = account(original);
  return quoteBlock(name, postText(original) || postLink(original));
}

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

export function isTruthSocialPost(answer: Json): boolean {
  return isStatus(answer);
}
