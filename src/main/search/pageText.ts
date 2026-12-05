import { parseHtml } from '../urlParser';
import type { UrlParseResult } from '../urlParser';
import { sendLog } from '../helpers';

const DISCUSSION_HOSTS: readonly string[] = [
  'ptt.cc', 'reddit.com', 'dcard.tw', 'mobile01.com', 'forum.gamer.com.tw', '5ch.net', 'news.ycombinator.com',
];
const DISCUSSION_MARKUP =
  /(?:"@type"\s*:\s*(?:\[[^\]]*?)?"|itemtype\s*=\s*["']https?:\/\/schema\.org\/)(?:DiscussionForumPosting|QAPage|SocialMediaPosting)\b/;

export const MIN_ARTICLE_CHARS = 400;

export function isDiscussionPage(html: string, url: string): boolean {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
  }
  if (DISCUSSION_HOSTS.some((site) => host === site || host.endsWith(`.${site}`))) return true;
  return DISCUSSION_MARKUP.test(html);
}

export async function readPageText(html: string, url: string): Promise<UrlParseResult> {
  if (isDiscussionPage(html, url)) return parseHtml(html, url, { blockBreaks: true, discussion: true });
  return await readArticleText(html, url) ?? parseHtml(html, url, { blockBreaks: true });
}

async function readArticleText(html: string, url: string): Promise<UrlParseResult | null> {
  try {
    const { readArticle } = await import('./articleReader');
    const article = readArticle(html);
    if (!article) return null;
    const parsed = parseHtml(article.content, url, { blockBreaks: true });
    if (parsed.cleanedText.length < MIN_ARTICLE_CHARS) return null;
    return { ...parsed, title: article.title || url };
  } catch (err) {
    sendLog(`🔎 [Search] reader view skipped ${url} (${err instanceof Error ? err.message : String(err)}) — reading the whole page`);
    return null;
  }
}
