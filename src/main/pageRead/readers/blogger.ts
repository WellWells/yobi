import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { findPageSite } from '../../../shared/pageSites';
import { textOf } from '../pageExtract';
import { articleNode, authorOf, bodyPictures, dayOf, isForSubscribers } from './blogParts';
import type { PageSiteReader } from './index';
import { commentCountOf, jsonLdNodes, readerPage, type ReaderReply } from './readerPage';

const BLOGGER = /<meta\s+(?:content=["']blogger["']\s+name=["']generator["']|name=["']generator["']\s+content=["']blogger["'])/i;
const POST_PATH = /^\/(?:\d{4}\/\d{2}|p)\/[^/]+\.html$/;
const AROUND_THE_POST = '.post-share-buttons, .related-posts, #related-posts, .jump-link';
const PICTURE_HOSTS = /(?:^|\.)(?:bp\.blogspot\.com|googleusercontent\.com)$/;

function hostOf(address: string | undefined): string {
  try {
    return new URL(address ?? '', 'https://invalid.invalid').hostname;
  } catch {
    return '';
  }
}

function largerCopy($: CheerioAPI, img: Element): string {
  const link = $(img).closest('a').attr('href');
  return PICTURE_HOSTS.test(hostOf(link)) && PICTURE_HOSTS.test(hostOf($(img).attr('src'))) ? link ?? '' : '';
}

function offsetMinutes(time: string): number {
  const found = /([+-])(\d{2}):(\d{2})$/.exec(time);
  return found ? (found[1] === '-' ? -1 : 1) * (Number(found[2]) * 60 + Number(found[3])) : 0;
}

function commentDay(link: string | undefined, offset: number): string {
  const moment = Number(/[?&]showComment=(\d{10,})/.exec(link ?? '')?.[1]);
  return Number.isFinite(moment) ? new Date(moment + offset * 60_000).toISOString().slice(0, 10) : '';
}

function commentsOf($: CheerioAPI, offset: number): ReaderReply[] {
  return $('.comment-thread li.comment').toArray().map((node) => {
    const block = $(node).children('.comment-block').first();
    const words = block.children('.comment-content').first().get(0);
    return {
      author: block.find('.comment-header cite.user').first().text().trim(),
      date: commentDay(block.find('.comment-header .datetime a').first().attr('href'), offset),
      text: words ? textOf($, words) : '',
    };
  }).filter((reply) => reply.text);
}

function postOf($: CheerioAPI): { post: Cheerio<AnyNode>; body: Element } | null {
  const body = $('.post-body').first();
  const element = body.get(0);
  if (!element) return null;
  const post = body.closest('.post-outer, .post, article');
  return { post: post.length > 0 ? post : body, body: element };
}

export const bloggerReader: PageSiteReader = {
  matches: (url, html) => POST_PATH.test(url.pathname) && BLOGGER.test(html) && !findPageSite(url.toString()),
  read(html, url) {
    const $ = load(html);
    const nodes = jsonLdNodes(html);
    const article = articleNode(nodes);
    const found = postOf($);
    if (!found || isForSubscribers(article)) return null;
    const text = textOf($, found.body, AROUND_THE_POST);
    if (!text) return null;
    const { post } = found;
    const time = post.find('.published[title], time.published[datetime]').first();
    const published = time.attr('datetime') ?? time.attr('title') ?? '';
    const pictures = $(found.body).clone();
    pictures.find(AROUND_THE_POST).remove();
    const holder = pictures.get(0);
    const replies = commentsOf($, offsetMinutes(published));
    const count = commentCountOf(nodes) ?? (replies.length > 0 ? replies.length : undefined);
    return {
      ...readerPage({
        title: post.find('.post-title').first().text().trim() || ($('meta[property="og:title"]').attr('content') ?? '').trim(),
        author: post.find('.post-author .fn, .post-author [itemprop="name"]').first().text().trim() || authorOf(article, nodes),
        publishedAt: dayOf(published) || dayOf(article?.datePublished),
        siteName: ($('meta[property="og:site_name"]').attr('content') ?? '').trim() || new URL(url).hostname,
        url,
        text,
        replies,
        images: holder ? bodyPictures($, holder, url, (img) => largerCopy($, img)) : [],
        ...(count === undefined ? {} : { replyCount: count }),
      }),
      method: 'site',
    };
  },
};
