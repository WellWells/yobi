import { net } from 'electron';
import { userAgentForUrl } from '../../userAgent';

export const NAVIGATION_HEADERS = {
  Accept: 'text/html,application/xhtml+xml',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Site': 'none',
} as const;

export function stayOnHosts(site: string, isHost: (host: string) => boolean): (host: string) => void {
  return (host) => {
    if (!isHost(host)) throw new Error(`${site} redirected to ${host}`);
  };
}

const SHORT_LINK_TIMEOUT_MS = 10_000;

export function resolveShortLink(url: string, signal?: AbortSignal): Promise<string | null> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const request = net.request({ url, method: 'GET', redirect: 'manual' });
    request.setHeader('User-Agent', userAgentForUrl(url));
    for (const [name, value] of Object.entries(NAVIGATION_HEADERS)) request.setHeader(name, value);
    let settled = false;
    const finish = (settle: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      settle();
    };
    const onAbort = (): void => {
      finish(() => reject(signal?.reason));
      request.abort();
    };
    const timer = setTimeout(() => {
      finish(() => reject(new Error(`${url} did not answer within ${SHORT_LINK_TIMEOUT_MS / 1_000} s`)));
      request.abort();
    }, SHORT_LINK_TIMEOUT_MS);
    signal?.addEventListener('abort', onAbort, { once: true });
    request.on('redirect', (_status, _method, location) => {
      finish(() => resolve(location));
      request.abort();
    });
    request.on('response', (response) => {
      response.on('data', () => {});
      const status = response.statusCode;
      finish(() => (status === 200 ? resolve(null) : reject(new Error(`${url} answered ${status}`))));
    });
    request.on('error', (err) => finish(() => reject(err)));
    request.end();
  });
}
