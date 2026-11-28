import { hostAllowlist, streamRequest } from '../downloader/streamFetch';
import type { FetchLike } from '../downloader/streamFetch';

/*
 * One request to a sticker shop or one of its CDNs (LINE's shop page, sticker and theme CDNs;
 * Kakao's shop API and item CDN). Each caller names the hosts it may reach, the most it reads, and
 * what the shop's "no such product" is; the body is counted as it arrives, and the step's Stop ends
 * the request.
 */

export interface FetchDeps {
  fetch?: FetchLike;
  signal?: AbortSignal;
}

export interface StoreFetchOptions extends FetchDeps {
  /** The shop's name, for the log: `LINE`, `Kakao`. */
  store: string;
  /** The hosts this request and its redirects may reach. */
  hosts: readonly string[];
  maxBytes: number;
  /** The error for a product the shop does not have. */
  notFound: () => Error;
  /** The answers that mean "no such product": 404 unless the shop says otherwise (LINE's emoji shop answers 400). */
  notFoundStatuses?: readonly number[];
}

/** The body, counted as it arrives: a server that names no length may send without end. */
export async function boundedBody(response: Response, maxBytes: number, store = 'The'): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    // Leaving the loop cancels the body.
    if (size > maxBytes) throw new Error(`${store} download is over ${maxBytes} bytes`);
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

/** One file from a shop: the product's absence is `notFound()`, any other failure a plain error. */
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
