import { findPageSite } from '../../shared/pageSites';
import { sendLog } from '../helpers';
import { parseHtml } from '../urlParser';
import type { UrlParseResult } from '../urlParser';
import { MIN_ARTICLE_CHARS, isDiscussionPage } from './discussionPage';

export { MIN_ARTICLE_CHARS, isDiscussionPage };

export interface PageSource extends UrlParseResult {
  whole: boolean;
}

export async function readPageText(html: string, url: string): Promise<PageSource> {
  return await readArticleText(html, url)
    ?? { ...parseHtml(html, url, { blockBreaks: true, discussion: isDiscussionPage(html, url) }), whole: false };
}

async function readArticleText(html: string, url: string): Promise<PageSource | null> {
  try {
    const { MIN_SITE_COMPLETE_CHARS, extractPageText } = await import('../pageRead/pageExtract');
    const page = extractPageText(html, url, findPageSite(url), (reason) => {
      sendLog(`🔎 [Search] reader view skipped ${url} (${reason})`);
    });
    if (!page || page.method === 'whole page' || page.method === 'discussion') return null;
    const whole = page.method === 'site' && !page.preview && page.text.length >= MIN_SITE_COMPLETE_CHARS;
    if (!whole && page.text.length < MIN_ARTICLE_CHARS) return null;
    return { title: page.title || url, url, cleanedText: page.text, truncated: page.truncated, whole };
  } catch (err) {
    sendLog(`🔎 [Search] could not read ${url} as an article (${err instanceof Error ? err.message : String(err)}) — reading the whole page`);
    return null;
  }
}
