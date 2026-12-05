import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import { assertPublicHttpUrl } from '../../net/ssrfGuard';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { errorText } from '../../../shared/errorText';
import { PTT_HOST, PTTWEB_HOST, parsePttUrl, pttArticleUrl, pttwebArticleUrl, type PttLink } from '../../../shared/linkSites/pttLinks';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import { withoutImageLinks, type PttImage } from './pttImages';
import { pttPost, readPttArticle, type PttArticle } from './pttPosts';
import { readPttwebArticle } from './pttwebPosts';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

const stayOnPtt = stayOnHosts('PTT', (host) => host === PTT_HOST);
const stayOnPttweb = stayOnHosts('pttweb', (host) => host === PTTWEB_HOST);

async function publicImages(images: readonly PttImage[]): Promise<PttImage[]> {
  const checked = await Promise.all(images.map(async (image) => {
    try {
      await assertPublicHttpUrl(image.url);
      return image;
    } catch (err) {
      sendLog(`📰 [PTT] Picture skipped: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }));
  return checked.filter((image): image is PttImage => image !== null);
}

export async function readPttThread(url: string, signal?: AbortSignal): Promise<XRead<XThread>> {
  const link = parsePttUrl(url);
  if (!link) return { status: 400, value: null };
  const pageUrl = pttArticleUrl(link.board, link.id);
  const { status, text, finalUrl } = await fetchRawResponse(pageUrl, {
    headers: { 'User-Agent': userAgentForUrl(pageUrl), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnPtt,
    signal,
  });
  if (new URL(finalUrl, pageUrl).pathname.startsWith('/ask/')) {
    sendLog(`📰 [PTT] The site asked before the article (${finalUrl}) — not answered`);
    return { status: 200, value: null };
  }
  if (status === 404) return readMirrorCopy(link, signal);
  if (status >= 400) return { status, value: null };
  const article = readPttArticle(text);
  if (!article) return { status, value: null };
  return { status: 200, value: await threadOf(article, link, (board) => pttArticleUrl(board, link.id)) };
}

async function readMirrorCopy(link: PttLink, signal?: AbortSignal): Promise<XRead<XThread>> {
  const copyUrl = pttwebArticleUrl(link.board, link.id);
  let answer: { status: number; text: string };
  try {
    answer = await fetchRawResponse(copyUrl, {
      headers: { 'User-Agent': userAgentForUrl(copyUrl), ...NAVIGATION_HEADERS },
      validateRedirectHost: stayOnPttweb,
      signal,
    });
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📰 [PTT] ${link.board} ${link.id} is gone from PTT, and pttweb could not be read: ${errorText(err)}`);
    return { status: 404, value: null };
  }
  const { status, text } = answer;
  const article = status === 200 ? readPttwebArticle(text) : null;
  if (!article) {
    sendLog(`📰 [PTT] ${link.board} ${link.id} is gone from PTT, and pttweb has no copy (HTTP ${status})`);
    return { status: 404, value: null };
  }
  sendLog(`📰 [PTT] ${link.board} ${link.id} is gone from PTT — reading pttweb's copy`);
  return { status: 200, value: await threadOf(article, link, (board) => pttwebArticleUrl(board, link.id)) };
}

async function threadOf(article: PttArticle, link: PttLink, linkFor: (board: string) => string): Promise<XThread> {
  const images = await publicImages(article.images);
  const board = article.board || link.board;
  const strings = getLangCache();
  const focal = pttPost(article, images, link.id, linkFor(board), (key, vars) => t(strings, key, vars));
  const unread = article.unread ? `, ${article.unread.count} more not shown` : '';
  sendLog(`📰 [PTT] Read ${board} ${link.id} — ${images.length} picture(s), ${article.pushes.length} push(es)${unread}`);
  const pushes = {
    board,
    title: article.title,
    body: withoutImageLinks(article.body, images),
    lines: article.pushes,
    ...(article.unread ? { unread: article.unread } : {}),
  };
  return { focal, replies: [], pushes };
}
