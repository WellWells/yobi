import { load } from 'cheerio';
import { textOf } from '../pageExtract';
import { articleNode, bodyPictures, dayOf, isForSubscribers } from './blogParts';
import type { PageLinkedApiReader } from './linkedApi';
import { jsonLdNodes } from './readerPage';
import { AROUND_THE_POST, isWordpressPost, wordpressFacts, wordpressPage, wordpressPostId } from './wordpress';

const FIELDS = 'id,title,content,date';
const CHECKED_TAIL_CHARS = 30;

type Answer = Record<string, unknown>;

export function wordpressApiRoot(html: string, url: string): string | null {
  const $ = load(html);
  const named = $('link[rel="https://api.w.org/"]').attr('href')
    ?? $('link[type="application/json+oembed"]').toArray()
      .map((link) => /^(.*\/wp-json\/)oembed\//.exec($(link).attr('href') ?? '')?.[1])
      .find(Boolean);
  if (!named) return null;
  try {
    const root = new URL(named, url);
    return root.hostname === new URL(url).hostname && root.protocol === 'https:' ? root.toString() : null;
  } catch {
    return null;
  }
}

export function wordpressPostAddress(root: string, id: string): string {
  const url = new URL(root);
  const route = `/wp/v2/posts/${id}`;
  if (url.searchParams.has('rest_route')) url.searchParams.set('rest_route', route);
  else url.pathname = `${url.pathname.replace(/\/?$/, '/')}${route.slice(1)}`;
  url.searchParams.set('_fields', FIELDS);
  return url.toString();
}

function rendered(field: unknown): string {
  const value = (field as Answer | undefined)?.rendered;
  return typeof value === 'string' ? value : '';
}

function squeezed(text: string): string {
  return text.replace(/\s+/g, '');
}

export const wordpressApiReader: PageLinkedApiReader = {
  address(html, url) {
    const id = wordpressPostId(html);
    if (!id || !isWordpressPost(new URL(url), html) || isForSubscribers(articleNode(jsonLdNodes(html)))) return null;
    const root = wordpressApiRoot(html, url);
    return root ? wordpressPostAddress(root, id) : null;
  },
  read(answer, html, url) {
    const post = answer as Answer;
    const content = post.content as Answer | undefined;
    if (String(post.id) !== wordpressPostId(html) || content?.protected === true) return null;
    const $body = load(`<section>${rendered(content)}</section>`, null, false);
    const body = $body('section').get(0);
    if (!body) return null;
    const text = textOf($body, body, AROUND_THE_POST);
    if (!text) return null;
    const $ = load(html);
    if (!squeezed($('body').text()).includes(squeezed(text).slice(-CHECKED_TAIL_CHARS))) return null;
    $body(body).find(AROUND_THE_POST).remove();
    const facts = wordpressFacts($, html, url);
    const title = load(`<p>${rendered(post.title)}</p>`, null, false)('p').text().trim();
    return wordpressPage({ ...facts, title: title || facts.title, publishedAt: dayOf(post.date) || facts.publishedAt }, text, bodyPictures($body, body, url), url);
  },
};
