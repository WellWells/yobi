import { ensureHttpScheme, fetchAndParse } from '../../urlParser';
import { isFetchableWebUrl } from '../../../shared/webUrl';
import { parseWebUrlList } from './urlList';
import { sendLog } from '../../helpers';
import { pageFetchLane } from '../lanes';
import { FlowAbortError } from '../runtime';
import { throwIfStopped } from '../stopSignal';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';
import { closePage, closeRunPages, openPage, runPageScript } from './browserPages';

async function fetchPage(url: string): Promise<{ text: string; image: string }> {
  const { cleanedText, image = '' } = await pageFetchLane.runExclusive(
    () => {
      throwIfStopped();
      return fetchAndParse(url, { bodyText: true });
    },
  );
  return { text: cleanedText, image };
}

function nonWebUrlError(url: string): FlowUserError {
  return new FlowUserError('flow.error.httpUrlOnly', { url }, 'browser: only http:// and https:// pages can be fetched.');
}

export async function execBrowser(
  config: Record<string, string>,
  onOutput?: FlowExecutorDeps['onStepOutput'],
): Promise<string> {
  const url = config.url ?? '';
  const requireAll = config.requireAll === 'true';
  const urlArray = parseWebUrlList(url, config.__urlRows === 'true');
  if (requireAll && (!url.trim() || urlArray?.length === 0)) {
    throw new FlowUserError('flow.error.browserNoUrls', {}, 'browser: at least one page URL is required');
  }
  if (!url) {
    onOutput?.({ page1: '' });
    return '';
  }

  const includeImage = config.includeImage === 'true';

  const pageFields: Record<string, string> = Object.fromEntries(
    Array.from({ length: urlArray?.length || 1 }, (_, index) => [`page${index + 1}`, '']),
  );
  onOutput?.(pageFields);

  const isLoneUrl = !urlArray && !/\s/.test(url.trim());
  const urlPreview = isLoneUrl || url.length <= 120 ? url : `${url.slice(0, 120)}…`;
  sendLog(`🌐 [Flow] Browser step URL: ${urlPreview}`);

  if (urlArray && urlArray.length > 0) {
    if (includeImage) sendLog('🖼️ [Flow] Browser: cover image is single-URL only — skipped for batch input');
    sendLog(`🌐 [Flow] Batch URL input: ${urlArray.length} URLs detected`);
    const parts: string[] = [];
    let firstError: unknown;
    let blankRow: FlowUserError | undefined;
    for (let i = 0; i < urlArray.length; i++) {
      const batchUrl = urlArray[i];
      sendLog(`🌐 [${i + 1}/${urlArray.length}] Fetching: ${batchUrl}`);
      try {
        if (!batchUrl.trim()) {
          const blank = new FlowUserError('flow.error.browserBlankUrl', { number: String(i + 1) }, `browser: URL ${i + 1} is empty`);
          blankRow ??= blank;
          throw blank;
        }
        if (!isFetchableWebUrl(batchUrl)) throw nonWebUrlError(batchUrl);
        const { text } = await fetchPage(batchUrl);
        if (requireAll && !text.trim()) throw new Error('The page returned no readable text');
        parts.push(text);
        pageFields[`page${i + 1}`] = text;
        sendLog(`✅ [${i + 1}/${urlArray.length}] OK — ${text.length} chars`);
      } catch (err) {
        if (err instanceof FlowAbortError) throw err;
        firstError ??= err;
        const msg = err instanceof Error ? err.message : String(err);
        sendLog(`❌ [${i + 1}/${urlArray.length}] Failed: ${msg}`);
      }
    }
    if (requireAll && parts.length !== urlArray.length) {
      if (blankRow) throw blankRow;
      const failed = String(urlArray.length - parts.length);
      const total = String(urlArray.length);
      const reason = firstError instanceof Error ? firstError.message : String(firstError);
      throw new FlowUserError('flow.error.browserIncomplete', { failed, total }, `browser: ${failed} of ${total} required pages could not be read — ${reason}`);
    }
    if (parts.length === 0) {
      if (urlArray.length === 1) throw firstError;
      const msg = firstError instanceof Error ? firstError.message : String(firstError);
      throw new Error(`browser: none of the ${urlArray.length} pages could be fetched — ${msg}`);
    }
    sendLog(`🌐 [Flow] Batch complete: ${parts.length}/${urlArray.length} succeeded`);
    onOutput?.(pageFields);
    return parts.join('\n\n---\n\n');
  }

  if (!isFetchableWebUrl(url)) throw nonWebUrlError(url);

  const { text, image } = await fetchPage(url);
  if (requireAll && !text.trim()) {
    throw new FlowUserError('flow.error.browserIncomplete', { failed: '1', total: '1' }, 'browser: the required page returned no readable text');
  }
  sendLog(`✅ [Flow] Browser: ${text.length} chars`);
  onOutput?.({ page1: text });

  if (includeImage) {
    sendLog(`🖼️ [Flow] Browser: cover image ${image ? `→ ${image}` : 'not found'}`);
    return JSON.stringify({ output: text, image });
  }

  return text;
}

export async function execBrowserOpen(config: Record<string, string>): Promise<string> {
  const url = ensureHttpScheme(config.url ?? '');
  if (!url) throw new FlowUserError('flow.error.browserOpenNoUrl', {}, 'browser_open requires a url');
  const flowId = (config.__flowId ?? '').trim();
  const show = config.show === 'true';
  const { id, title, url: finalUrl } = await openPage(url, { show, flowId });
  sendLog(`🌐 [Flow] Opened page ${id} → ${finalUrl}${show ? ' (visible)' : ''}`);
  return JSON.stringify({ id, title, url: finalUrl });
}

export async function execBrowserJs(config: Record<string, string>, timeoutMs: number): Promise<string> {
  const pageId = (config.page ?? '').trim();
  const code = config.code ?? '';
  if (!pageId) {
    throw new FlowUserError(
      'flow.error.noPage',
      {},
      'browser_js: no page handle (set page to a {{tab}} from browser_open)',
    );
  }
  if (!code.trim()) return '';
  return runPageScript(pageId, code, timeoutMs);
}

export function execBrowserClose(config: Record<string, string>): string {
  const handle = (config.page ?? '').trim();
  const flowId = (config.__flowId ?? '').trim();
  if (handle.toLowerCase() === 'all') {
    closeRunPages(flowId);
    sendLog('🧹 [Flow] Closed all pages opened by this run');
    return '';
  }
  const ok = closePage(handle);
  sendLog(ok ? `🧹 [Flow] Closed page ${handle}` : `⚠️ [Flow] No live page for handle ${handle}`);
  return '';
}
