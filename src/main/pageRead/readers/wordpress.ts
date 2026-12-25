import { load, type CheerioAPI } from 'cheerio';
import { isTag, type Element } from 'domhandler';
import { findPageSite } from '../../../shared/pageSites';
import type { PageRead } from '../pageReader';
import { MIN_COMPLETE_CHARS, textOf } from '../pageExtract';
import { MAX_CONTENT_CHARS } from '../../urlParser';
import { articleNode, authorOf, bodyPictures, dayOf, isForSubscribers } from './blogParts';
import type { PageSiteReader } from './index';
import { commentCountOf, jsonLdNodes, readerPage, type ReaderReply } from './readerPage';

const WORDPRESS = /\/wp-content\/|\/wp-json\/|<link[^>]+rel=["']https:\/\/api\.w\.org\/["']|<meta[^>]+content=["']WordPress/i;
const CONTAINERS = ['.entry-content', '.wp-block-post-content', '.post-content', '.post-entry', '.td-post-content', '.single-content', '.article-content'];
const PAGER = '.post-nav-links, .page-links';
export const AROUND_THE_POST = [
  '.sharedaddy', '.jp-relatedposts', '#jp-relatedposts', '#jp-post-flair', '.jp-post-flair', '.wpcnt', '.wordads-ad-wrapper',
  '.addtoany_share_save_container', '.addtoany_content', '.a2a_kit', '.yarpp-related', '.yarpp', '.crp_related',
  '[id^="ez-toc"]', '[class^="ez-toc"]', '.lwptoc', '#toc_container', '.heateor_sss_sharing_container', '.jeg_share_button',
  '.adsbygoogle', 'ins', '[class*="advads-"]', '.code-block', '.post-password-form', '.post-tags', '.tags-links', '.jeg_post_tags',
  PAGER,
].join(', ');

export function wordpressPostId(html: string): string | null {
  const body = /<body[^>]*\bclass=["']([^"']*)["']/i.exec(html)?.[1] ?? '';
  const classes = body.split(/\s+/);
  if (!classes.includes('single-post')) return null;
  return classes.map((name) => /^postid-(\d+)$/.exec(name)?.[1]).find(Boolean) ?? null;
}

export function isWordpressPost(url: URL, html: string): boolean {
  return !findPageSite(url.toString()) && wordpressPostId(html) !== null && WORDPRESS.test(html) && !html.includes('post-password-form');
}

export function wordpressComments($: CheerioAPI): ReaderReply[] {
  return $('.comment-list li.comment, .commentlist li.comment, ol.comments li.comment').toArray().map((node) => {
    const comment = $(node);
    const own = comment.children('article, .comment-body, .comment-wrap').first();
    const block = own.length > 0 ? own : comment;
    const words = block.find('.comment-content, .comment-text').first().get(0);
    return {
      author: block.find('.comment-author .fn, .fn').first().text().trim(),
      date: dayOf(block.find('time[datetime]').first().attr('datetime')),
      text: words ? textOf($, words) : '',
    };
  }).filter((reply) => reply.text);
}

export interface PostFacts {
  title: string;
  author: string;
  publishedAt: string;
  siteName: string;
  replies: ReaderReply[];
  replyCount?: number;
}

export function wordpressFacts($: CheerioAPI, html: string, url: string): PostFacts {
  const nodes = jsonLdNodes(html);
  const article = articleNode(nodes);
  const replies = wordpressComments($);
  const count = commentCountOf(nodes) ?? (replies.length > 0 ? replies.length : undefined);
  return {
    title: $('h1.entry-title').first().text().trim() || ($('meta[property="og:title"]').attr('content') ?? '').trim() || $('h1').first().text().trim(),
    author: authorOf(article, nodes) || ($('meta[name="author"]').attr('content') ?? '').trim() || $('.entry-meta .author .fn, a[rel="author"]').first().text().trim(),
    publishedAt: dayOf($('meta[property="article:published_time"]').attr('content')) || dayOf(article?.datePublished) || dayOf($('time.entry-date').first().attr('datetime')),
    siteName: ($('meta[property="og:site_name"]').attr('content') ?? '').trim() || new URL(url).hostname,
    replies,
    ...(count === undefined ? {} : { replyCount: count }),
  };
}

const MIN_PART_PARAGRAPHS = 2;

function isPartOfStory($: CheerioAPI, other: Element, main: Element): boolean {
  const article = $(main).closest('article').get(0);
  return article !== undefined
    && $(other).closest('article').get(0) === article
    && $(other).attr('class') === $(main).attr('class')
    && $(other).find(main).length === 0
    && $(main).find(other).length === 0
    && $(other).find('p').length >= MIN_PART_PARAGRAPHS;
}

function containersOf($: CheerioAPI, id: string): { elements: Element[]; text: string } | null {
  const scope = $(`#post-${id}, .post-${id}`).length > 0 ? `:is(#post-${id}, .post-${id}) ` : '';
  for (const container of CONTAINERS) {
    const found = $(`${scope}${container}`).toArray().filter(isTag).map((element) => ({ element, text: textOf($, element, AROUND_THE_POST) }));
    const best = found.reduce((longest, one) => (one.text.length > longest.text.length ? one : longest), { element: null as Element | null, text: '' });
    const { element } = best;
    if (!element) continue;
    const parts = found.filter((one) => one.element === element || (one.text && isPartOfStory($, one.element, element)));
    return { elements: parts.map((one) => one.element), text: parts.map((one) => one.text).join('\n\n') };
  }
  return null;
}

export function wordpressPage(facts: PostFacts, text: string, images: string[], url: string, paged = false): PageRead {
  const complete = !paged && text.length >= MIN_COMPLETE_CHARS && text.length <= MAX_CONTENT_CHARS;
  return { ...readerPage({ ...facts, url, text, images }), method: 'site', complete };
}

export const wordpressReader: PageSiteReader = {
  matches: (url, html) => isWordpressPost(url, html),
  read(html, url) {
    const $ = load(html);
    const id = wordpressPostId(html);
    if (!id || isForSubscribers(articleNode(jsonLdNodes(html)))) return null;
    const body = containersOf($, id);
    if (!body?.text) return null;
    const pictures = $('<div>').append($(body.elements).clone());
    pictures.find(AROUND_THE_POST).remove();
    const holder = pictures.get(0);
    const paged = $(PAGER).find('a[href]').length > 0;
    return wordpressPage(wordpressFacts($, html, url), body.text, holder && isTag(holder) ? bodyPictures($, holder, url) : [], url, paged);
  },
};
