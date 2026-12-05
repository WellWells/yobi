import { config } from '../config';
import { sendLog } from '../helpers';
import type { UrlParseResult } from '../urlParser';
import { PageReadError } from './pageReader';
import { readPageLink } from './pageReadLive';

export async function pagePromptFor(url: string, signal?: AbortSignal): Promise<UrlParseResult | null> {
  if (!config.pageConnectorEnabled) return null;
  try {
    const page = await readPageLink(url, signal);
    const archived = page.archived ? `Archived copy of ${page.archived.day}: the site no longer has this page.\n` : '';
    const published = page.publishedAt ? `Published: ${page.publishedAt}\n` : '';
    const heading = archived || published ? `${archived}${published}\n` : '';
    return { title: page.title, url: page.archived?.url ?? page.url, cleanedText: `${heading}${page.text}`, truncated: page.truncated };
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err instanceof PageReadError && err.reason === 'sign-in') throw err;
    sendLog(`📄 [PageRead] ${err instanceof Error ? err.message : String(err)} — reading the page the usual way`);
    return null;
  }
}
