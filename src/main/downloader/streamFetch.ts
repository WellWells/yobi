import { StreamHttpError, StreamRefusedError } from './streamTypes';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type HostAllowlist = (host: string) => boolean;

export interface StreamRequestOptions {
  isAllowedHost: HostAllowlist;
  headers?: Readonly<Record<string, string>>;
  fetch?: FetchLike;
  signal?: AbortSignal;
}

export const RESPONSE_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 5;

export function hostAllowlist(domains: readonly string[]): HostAllowlist {
  const names = domains.map((d) => d.toLowerCase().replace(/^\.+/, ''));
  return (host) => {
    const h = host.toLowerCase();
    return names.some((name) => h === name || h.endsWith(`.${name}`));
  };
}

export function assertStreamUrl(url: string, isAllowedHost: HostAllowlist): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new StreamRefusedError('Refused a stream URL that does not parse');
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
    throw new StreamRefusedError(`Refused ${parsed.protocol}//${parsed.host}: not a plain https URL`);
  }
  if (!isAllowedHost(parsed.hostname)) throw new StreamRefusedError(`Refused ${parsed.hostname}: not one of the site's hosts`);
  return parsed;
}

export interface StreamRequestInit {
  method?: 'GET' | 'HEAD';
  range?: { offset: number; length?: number };
  signal?: AbortSignal;
}

function rangeHeader(range: NonNullable<StreamRequestInit['range']>): string {
  return `bytes=${range.offset}-${range.length !== undefined ? range.offset + range.length - 1 : ''}`;
}

export async function streamRequest(url: string, options: StreamRequestOptions, init: StreamRequestInit = {}): Promise<{ response: Response; finalUrl: string }> {
  const fetchFn = options.fetch ?? fetch;
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    assertStreamUrl(current, options.isAllowedHost);
    const unanswered = new AbortController();
    const timer = setTimeout(() => unanswered.abort(new StreamHttpError(`No answer within ${RESPONSE_TIMEOUT_MS / 1_000} s`, 0)), RESPONSE_TIMEOUT_MS);
    const signals = [unanswered.signal, ...(options.signal ? [options.signal] : []), ...(init.signal ? [init.signal] : [])];
    let response: Response;
    try {
      response = await fetchFn(current, {
        method: init.method ?? 'GET',
        redirect: 'manual',
        headers: { ...options.headers, ...(init.range ? { Range: rangeHeader(init.range) } : {}) },
        signal: AbortSignal.any(signals),
      });
    } finally {
      clearTimeout(timer);
    }
    const location = response.headers.get('location');
    if (response.status < 300 || response.status > 399 || !location) return { response, finalUrl: current };
    await response.body?.cancel().catch(() => {});
    current = new URL(location, current).toString();
  }
  throw new StreamRefusedError(`More than ${MAX_REDIRECTS} redirects`);
}

export async function fetchStreamText(url: string, options: StreamRequestOptions, maxBytes = 8_000_000): Promise<{ text: string; finalUrl: string }> {
  const { response, finalUrl } = await streamRequest(url, options);
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new StreamHttpError(`HTTP ${response.status} for ${new URL(finalUrl).hostname}`, response.status);
  }
  const length = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(length) && length > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw new StreamHttpError(`The playlist is over ${maxBytes} bytes`, response.status);
  }
  return { text: await boundedText(response, maxBytes), finalUrl };
}

async function boundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > maxBytes) throw new StreamHttpError(`The playlist is over ${maxBytes} bytes`, response.status);
    parts.push(chunk);
  }
  return new TextDecoder().decode(Buffer.concat(parts));
}

export async function contentLength(url: string, options: StreamRequestOptions): Promise<number | null> {
  try {
    const { response } = await streamRequest(url, options, { method: 'HEAD' });
    await response.body?.cancel().catch(() => {});
    const length = Number(response.headers.get('content-length') ?? '');
    return response.ok && Number.isFinite(length) && length > 0 ? length : null;
  } catch (err) {
    options.signal?.throwIfAborted();
    if (err instanceof StreamRefusedError) throw err;
    return null;
  }
}
