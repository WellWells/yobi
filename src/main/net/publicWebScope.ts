import { AsyncLocalStorage } from 'node:async_hooks';
import * as net from 'node:net';
import { BlockedAddressError, assertPublicHttpUrl, isBlockedAddress } from './ssrfGuard';

const scope = new AsyncLocalStorage<boolean>();

export function withPublicWebOnly<T>(fn: () => Promise<T>): Promise<T> {
  return scope.run(true, fn);
}

export function publicWebOnlyIf<T>(on: boolean, fn: () => Promise<T>): Promise<T> {
  return on ? withPublicWebOnly(fn) : fn();
}

export function isPublicWebOnly(): boolean {
  return scope.getStore() === true;
}

export const PRIVATE_ADDRESS_REFUSAL =
  'This address is on this computer or a local network, and pages there are never read for a chat-app message. Do not retry it or another local address; tell the user it cannot be read from here.';

export class PrivateAddressRefusedError extends Error {
  constructor(readonly url: string) {
    super(`${PRIVATE_ADDRESS_REFUSAL} (${url})`);
    this.name = 'PrivateAddressRefusedError';
  }
}

export async function assertPublicWebUrl(url: string): Promise<void> {
  try {
    await assertPublicHttpUrl(url);
  } catch (err) {
    if (err instanceof BlockedAddressError) throw new PrivateAddressRefusedError(url);
    throw err;
  }
}

const LOCAL_HOST_NAMES = /(?:^|\.)localhost\.?$/;

export function assertPublicHostLiteral(host: string, url: string): void {
  const bare = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (LOCAL_HOST_NAMES.test(bare)) throw new PrivateAddressRefusedError(url);
  if (net.isIP(bare) && isBlockedAddress(bare)) throw new PrivateAddressRefusedError(url);
}

const NETWORK_SCHEMES = new Set(['http:', 'https:', 'ws:', 'wss:']);
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

export function createPublicRequestCheck(): (url: string) => Promise<boolean> {
  const verdicts = new Map<string, Promise<boolean>>();
  return (url) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return Promise.resolve(false);
    }
    if (LOCAL_SCHEMES.has(parsed.protocol)) return Promise.resolve(true);
    if (!NETWORK_SCHEMES.has(parsed.protocol)) return Promise.resolve(false);
    let verdict = verdicts.get(parsed.host);
    if (!verdict) {
      verdict = assertPublicHttpUrl(`http://${parsed.host}/`).then(() => true, () => false);
      verdicts.set(parsed.host, verdict);
    }
    return verdict;
  };
}

export type RawHop<R> = { response: R } | { redirectTo: string; method: string };

const MAX_PUBLIC_REDIRECTS = 10;

export async function followPublicRedirects<R>(
  url: string,
  validateRedirectHost: ((host: string) => void) | undefined,
  request: (url: string, method: string) => Promise<RawHop<R>>,
): Promise<{ response: R; finalUrl: string }> {
  let current = url;
  let method = '';
  for (let hop = 0; hop <= MAX_PUBLIC_REDIRECTS; hop++) {
    await assertPublicWebUrl(current);
    const result = await request(current, method);
    if ('response' in result) return { response: result.response, finalUrl: current };
    validateRedirectHost?.(new URL(result.redirectTo).hostname.toLowerCase());
    current = result.redirectTo;
    method = result.method;
  }
  throw new Error('Too many redirects');
}
