import * as dns from 'node:dns/promises';
import * as net from 'node:net';

function ipv6ToHextets(address: string): number[] | null {
  const ip = address.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_all, a, b, c, d) => (
    `${(Number(a) * 256 + Number(b)).toString(16)}:${(Number(c) * 256 + Number(d)).toString(16)}`
  ));
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  let parts: string[];
  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(':') : [];
    const right = halves[1] ? halves[1].split(':') : [];
    const fill = 8 - left.length - right.length;
    if (fill < 0) return null;
    parts = [...left, ...Array(fill).fill('0'), ...right];
  } else {
    parts = ip.split(':');
  }
  if (parts.length !== 8) return null;
  return parts.map((h) => parseInt(h || '0', 16));
}

export function isBlockedAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const p = ip.split('.').map(Number);
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (/^fe[89ab]/.test(lower) || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    const hextets = ipv6ToHextets(lower);
    if (hextets) {
      const mapped = hextets.slice(0, 5).every((h) => h === 0) && hextets[5] === 0xffff;
      const compat = hextets.slice(0, 6).every((h) => h === 0);
      const nat64 = hextets[0] === 0x64 && hextets[1] === 0xff9b && hextets.slice(2, 6).every((h) => h === 0);
      if (mapped || compat || nat64) {
        const [h6, h7] = [hextets[6], hextets[7]];
        return isBlockedAddress(`${(h6 >> 8) & 0xff}.${h6 & 0xff}.${(h7 >> 8) & 0xff}.${h7 & 0xff}`);
      }
    }
    return false;
  }
  return false;
}

export class BlockedAddressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedAddressError';
  }
}

const MAX_GUARDED_REDIRECTS = 5;
const HEADERS_FOR_ANY_SITE = ['accept', 'accept-language', 'content-type', 'mcp-protocol-version', 'user-agent', 'x-requested-with'];

function sameSite(from: URL, to: URL): boolean {
  return from.origin === to.origin || (from.host === to.host && from.protocol === 'http:' && to.protocol === 'https:');
}

export async function guardedFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  let url = new URL(input);
  let request: RequestInit = { ...init, redirect: 'manual' };
  for (let hop = 0; hop <= MAX_GUARDED_REDIRECTS; hop++) {
    await assertPublicHttpUrl(url.toString());
    const res = await fetch(url.toString(), request);
    if (res.status < 300 || res.status >= 400 || init?.redirect === 'manual') return res;
    const location = res.headers.get('location');
    if (!location) return res;
    void res.body?.cancel().catch(() => {});
    if (init?.redirect === 'error') throw new Error(`redirect refused: ${url.host}`);
    const next = new URL(location, url);
    if (url.protocol === 'https:' && next.protocol === 'http:') throw new Error(`redirect from https to http refused: ${next.host}`);
    if (!sameSite(url, next)) {
      const sent = new Headers(request.headers);
      request = {
        ...request,
        headers: Object.fromEntries(HEADERS_FOR_ANY_SITE.flatMap((name) => {
          const value = sent.get(name);
          return value === null ? [] : [[name, value]];
        })),
      };
    }
    url = next;
  }
  throw new Error('Too many redirects');
}

export async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  const u = new URL(rawUrl);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`unsupported protocol: ${u.protocol}`);
  }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isBlockedAddress(host)) throw new BlockedAddressError(`blocked address: ${host}`);
    return u;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (resolved.length === 0) throw new Error(`could not resolve host: ${host}`);
  for (const { address } of resolved) {
    if (isBlockedAddress(address)) throw new BlockedAddressError(`host resolves to a blocked address: ${host} → ${address}`);
  }
  return u;
}
