import { hostAllowlist, streamRequest } from '../downloader/streamFetch';
import type { FetchLike } from '../downloader/streamFetch';

export interface FetchDeps {
  fetch?: FetchLike;
  signal?: AbortSignal;
}

export interface StoreFetchOptions extends FetchDeps {
  store: string;
  hosts: readonly string[];
  maxBytes: number;
  notFound: () => Error;
  notFoundStatuses?: readonly number[];
}

export async function boundedBody(response: Response, maxBytes: number, store = 'The'): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > maxBytes) throw new Error(`${store} download is over ${maxBytes} bytes`);
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

export async function fetchStoreFile(url: string, options: StoreFetchOptions): Promise<Buffer> {
  options.signal?.throwIfAborted();
  const { response } = await streamRequest(url, {
    isAllowedHost: hostAllowlist(options.hosts),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
  if ((options.notFoundStatuses ?? [404]).includes(response.status)) {
    await response.body?.cancel().catch(() => {});
    throw options.notFound();
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`${options.store}'s server answered ${response.status}`);
  }
  return boundedBody(response, options.maxBytes, options.store);
}
