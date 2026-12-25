import { AsyncLocalStorage } from 'node:async_hooks';
import * as net from 'node:net';
import { standingNow } from '../botChat/botWork';
import { BlockedAddressError, assertPublicHttpUrl, isBlockedAddress } from './ssrfGuard';

const scope = new AsyncLocalStorage<boolean>();

export function withPublicWebOnly<T>(fn: () => Promise<T>): Promise<T> {
  return scope.run(true, fn);
}

export function publicWebOnlyIf<T>(on: boolean, fn: () => Promise<T>): Promise<T> {
  return on ? withPublicWebOnly(fn) : fn();
}

export function isPublicWebOnly(): boolean {
  return scope.getStore() === true || standingNow()?.owner === false;
}

export const PRIVATE_ADDRESS_REFUSAL =
  'This address is on this computer or a local network, and pages there are never read for a chat-app message or by an AI step of a flow. Do not retry it or another local address; tell the user it cannot be read from here.';

export class PrivateAddressRefusedError extends Error {
  constructor(readonly url: string) {
    super(PRIVATE_ADDRESS_REFUSAL);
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

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'proxy-authorization'] as const;

function nextHopInit(init: RequestInit, status: number, from: string, to: string): RequestInit {
  const method = (init.method ?? 'GET').toUpperCase();
  const becomesGet = status === 303 ? method !== 'GET' && method !== 'HEAD' : (status === 301 || status === 302) && method === 'POST';
  const next: RequestInit = becomesGet ? { ...init, method: 'GET', body: undefined } : { ...init };
  if (new URL(from).origin === new URL(to).origin) return next;
  const headers = new Headers(init.headers);
  for (const name of CREDENTIAL_HEADERS) headers.delete(name);
  return { ...next, headers };
}

export async function fetchInRunScope(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isPublicWebOnly()) return fetch(url, init);
  let current = url;
  let hopInit: RequestInit = { ...init, redirect: 'manual' };
  for (let hop = 0; hop <= MAX_PUBLIC_REDIRECTS; hop++) {
    await assertPublicWebUrl(current);
    const response = await fetch(current, hopInit);
    const location = response.headers.get('location');
    if (!REDIRECT_STATUSES.has(response.status) || !location) return response;
    await response.body?.cancel().catch(() => {});
    const next = new URL(location, current).href;
    hopInit = nextHopInit(hopInit, response.status, current, next);
    current = next;
  }
  throw new Error('Too many redirects');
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
