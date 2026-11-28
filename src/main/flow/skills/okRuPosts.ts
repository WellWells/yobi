import { load } from 'cheerio';
import type { CheerioAPI } from 'cheerio';
import { parseOkRuUrl, type OkRuLink } from '../../../shared/linkSites/okRuLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import { quoteBlock } from './mastodonStatus';
import { okRuPictureUrl, parseJson } from './okRuVideo';
import type { XMedia, XPost } from './xPosts';

/*
 * Parsing an OK.ru topic or note as its page shows it to a visitor: the post whole in the page's
 * JSON-LD (`Article`), the twenty newest comments in its HTML. What the JSON-LD leaves out — the
 * post a reshare shares — is in the topic's own block, `.mlr_cnt`, shortened and with a link to
 * that post's page; the comments (`.mlr_disc`) have videos of their own, which are not the post's.
 */

/** Hangul fillers: letters that show nothing, which some people are named by. */
const BLANK_LETTERS = /(?=\p{L})\p{Default_Ignorable_Code_Point}/gu;

function tidy(text: string): string {
  return text.replace(/\r/g, '').replace(/[ \t ]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The page's `Article` about the post with this number. */
function articleOf($: CheerioAPI, postNumber: string): Json | undefined {
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    const data = obj(parseJson($(el).text()));
    for (const raw of [data, ...arr(data?.['@graph'])]) {
      const node = obj(raw);
      if (node?.['@type'] === 'Article' && str(node.url).replace(/\/$/, '').endsWith(`/${postNumber}`)) return node;
    }
  }
  return undefined;
}

/**
 * Its own words; "" for a post without any. Never the headline: a post with words opens with it,
 * and one without (a wordless reshare) has the page's own title there, in the site's language.
 */
function articleText(article: Json): string {
  return tidy(str(article.articleBody));
}

function photos(article: Json): XMedia[] {
  const images = arr(article.image).map((raw) => okRuPictureUrl(obj(raw)?.contentUrl)).filter(Boolean);
  return [...new Set(images)].map((image) => ({ kind: 'photo' as const, image, width: 0, height: 0, durationMs: 0, variants: [] }));
}

/** Who wrote it: the group's (or person's) name, and its short name when it has one. */
function writerOf(article: Json): { author: string; name: string } {
  const writer = obj(arr(article.author)[0]);
  const path = /^https:\/\/ok\.ru\/([A-Za-z0-9][A-Za-z0-9._-]*)\/?$/.exec(str(writer?.url));
  return { author: path?.[1] ?? '', name: tidy(str(writer?.name)) };
}

/** An element's text as the page shows it: line breaks kept, an emoji picture as the emoji. */
function shownText(html: string | null): string {
  const $ = load(html ?? '');
  $('br').replaceWith('\n');
  // A heading of the newer editor is a line of its own; the older one's runs on into its text.
  $('.media-text-token').append('\n');
  $('img').each((_, el) => {
    const alt = $(el).attr('alt') ?? '';
    // A sticker-like smile of the site's own is named by a code ("#u9b133b8d9bs#"), which says nothing.
    $(el).replaceWith(/^#.*#$/.test(alt) || !$(el).is('.emoji, .usmile') ? '' : $('<i></i>').text(alt));
  });
  return tidy($('body').text());
}

export interface OkRuShared {
  name: string;
  /** As the reshare's page shows it: only its first lines when it is long. */
  text: string;
  /** The shared post's own page, which has all of it; null when the block links to no post. */
  link: OkRuLink | null;
}

const SHARED_BLOCK = '.media-shared__v2';

/** The post a reshare shares, as its own block on the page shows it. */
function sharedPost($: CheerioAPI): OkRuShared | null {
  const block = $(`.mlr_cnt ${SHARED_BLOCK}`).first();
  if (block.length === 0) return null;
  const href = block.find('a.media-link_a[href]').first().attr('href') ?? '';
  return {
    name: tidy(block.find('.media-shared_n .o').first().text()),
    text: shownText(block.find('.media-text_cnt_tx').first().html()),
    link: href.startsWith('/') ? parseOkRuUrl(`https://ok.ru${href}`) : null,
  };
}

/**
 * The reshare with the post it shares quoted under its own words: whole and with its pictures and
 * videos when `original` was read, else as the reshare's page shows it.
 */
export function withOkRuShared(post: XPost, shared: OkRuShared, original: XPost | null): XPost {
  const said = [original ? original.text : shared.text, original?.link || shared.link?.url].filter(Boolean).join('\n');
  const quoteMedia = original?.media ?? [];
  return {
    ...post,
    text: [post.text, said ? quoteBlock(shared.name || original?.name || '', said) : ''].filter(Boolean).join('\n\n'),
    image: post.image || original?.image || '',
    quoteMedia,
  };
}

export interface OkRuTopic {
  /** With its own words, pictures and no videos yet. */
  post: XPost;
  /** The videos the post shows, by id, for the reader to fetch. */
  videoIds: string[];
  /** The post it shares; null when it is no reshare. */
  shared: OkRuShared | null;
}

/** A post shows more videos than this only in a playlist; the rest stay on the site. */
export const OK_RU_VIDEOS_MAX = 4;

function videoIds($: CheerioAPI, article: Json): string[] {
  const named = arr(article.video).map((raw) => parseOkRuUrl(str(obj(raw)?.url))?.id.replace(/^video-/, '') ?? '');
  const played = $('.mlr_cnt [data-module="OKVideo"][data-movie-id]').toArray()
    .filter((el) => $(el).closest(SHARED_BLOCK).length === 0)
    .map((el) => $(el).attr('data-movie-id') ?? '');
  return [...new Set([...named, ...played])].filter((id) => /^\d+$/.test(id)).slice(0, OK_RU_VIDEOS_MAX);
}

/** The topic or note on this page; null when the page holds none. `id` and `url` are the link's. */
export function okRuTopic(html: string, link: { id: string; url: string }): OkRuTopic | null {
  const $ = load(html);
  const article = articleOf($, link.id.replace(/^\D+/, ''));
  if (!article) return null;
  const at = Date.parse(str(article.datePublished));
  const media = photos(article);
  return {
    post: {
      id: link.id,
      ...writerOf(article),
      createdAt: Number.isFinite(at) ? at : 0,
      text: articleText(article),
      link: parseOkRuUrl(str(article.url))?.url ?? link.url,
      image: media[0]?.image ?? '',
      replyCount: num(article.commentCount),
      likeCount: 0,
      inReplyTo: '',
      isRepost: false,
      media,
      quoteMedia: [],
    },
    videoIds: videoIds($, article),
    shared: sharedPost($),
  };
}

/**
 * The comments on the page, oldest first as the site shows them: the twenty newest. An answer to
 * another of them opens with that one's name; one to a comment not on the page answers the post.
 * A comment of nothing but a sticker, a picture or a video has no words and is left out.
 */
export function okRuComments(html: string, post: Pick<XPost, 'id' | 'link'>): XPost[] {
  const $ = load(html);
  const found = $('.mlr_disc [id^="cmt-"][data-id]').toArray().map((el) => {
    const comment = $(el);
    const likes = comment.find('.klass_w').first().text().replace(/\s/g, '');
    return {
      id: comment.attr('data-id') ?? '',
      name: tidy(comment.find('.comments_current__header__main__author').first().text().replace(BLANK_LETTERS, ' ')),
      text: shownText(comment.find('.comments_current__body .js-text-full').first().html()),
      parent: comment.find('.comments_replied[data-rid]').first().attr('data-rid') ?? '',
      at: Number(comment.attr('data-time')),
      likes: /^\d+$/.test(likes) ? Number(likes) : 0,
    };
  });
  const names = new Map(found.map((comment) => [comment.id, comment.name]));
  return found.filter((comment) => comment.text).map((comment) => {
    const answered = names.get(comment.parent);
    return {
      id: comment.id,
      author: '',
      name: comment.name,
      createdAt: Number.isFinite(comment.at) ? comment.at : 0,
      text: answered ? `@${answered} ${comment.text}` : comment.text,
      link: post.link,
      image: '',
      replyCount: 0,
      likeCount: comment.likes,
      inReplyTo: names.has(comment.parent) ? comment.parent : post.id,
      isRepost: false,
      media: [],
      quoteMedia: [],
    };
  });
}
