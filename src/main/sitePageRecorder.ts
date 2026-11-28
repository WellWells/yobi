import type { WebContents } from 'electron';

/*
 * What a site page's own scripts receive, kept for the read (`sitePage.ts`, a site's `records`):
 * some answers a site gives its own page it refuses to an address fetched by anything else. Read
 * through the DevTools protocol; nothing is asked of the site that the page did not ask itself.
 */

export interface RecordedResponse {
  url: string;
  status: number;
  body: string;
}

/** Enough for a page's own requests of one kind; a page that polls does not grow it without end. */
const MAX_RECORDED = 20;

/**
 * Records, from now on, the page's answers whose address `matches`. `contents` must be on a page
 * already (a blank one): one that never loaded a page has nothing to answer the protocol. A window
 * that cannot be watched records nothing; the read goes on without.
 */
export async function recordResponses(contents: WebContents, matches: (url: string) => boolean): Promise<readonly RecordedResponse[]> {
  const recorded: RecordedResponse[] = [];
  const pending = new Map<string, { url: string; status: number }>();
  const dbg = contents.debugger;
  try {
    if (!dbg.isAttached()) dbg.attach('1.3');
    dbg.on('message', (_event, method: string, params: Record<string, unknown>) => {
      const requestId = String(params.requestId ?? '');
      if (method === 'Network.responseReceived') {
        const response = params.response as { url: string; status: number };
        if (matches(response.url)) pending.set(requestId, { url: response.url, status: response.status });
        return;
      }
      if (method !== 'Network.loadingFinished') return;
      const entry = pending.get(requestId);
      if (!entry) return;
      pending.delete(requestId);
      void dbg.sendCommand('Network.getResponseBody', { requestId }).then((res: { body: string; base64Encoded: boolean }) => {
        if (recorded.length >= MAX_RECORDED) return;
        recorded.push({ ...entry, body: res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body });
      }).catch(() => {});
    });
    await dbg.sendCommand('Network.enable');
  } catch {
    // Nothing recorded: what needs it does without.
  }
  return recorded;
}
