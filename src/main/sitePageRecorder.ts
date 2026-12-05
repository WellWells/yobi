import type { WebContents } from 'electron';

export interface RecordedResponse {
  url: string;
  status: number;
  body: string;
}

const MAX_RECORDED = 20;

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
  }
  return recorded;
}
