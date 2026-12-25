import type * as http from 'node:http';
import * as net from 'node:net';
import { plainAddress } from '../../shared/yobiApi';
import type { YobiApiAddress } from '../../shared/yobiApi';
import { isBlockedAddress } from '../net/ssrfGuard';

export function cameThroughProxy({ headers }: Pick<http.IncomingMessage, 'headers'>): boolean {
  return ['x-forwarded-for', 'x-forwarded-proto', 'forwarded', 'x-real-ip', 'via'].some((name) => headers[name] !== undefined);
}

export function forwardedScheme({ headers }: Pick<http.IncomingMessage, 'headers'>): string {
  return String(headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
}

export function clientAddress(remote: string | undefined, forwarded: string | string[] | undefined): string {
  const peer = plainAddress(remote);
  if (peer !== '::1' && !peer.startsWith('127.')) return peer;
  return plainAddress((Array.isArray(forwarded) ? forwarded.join(',') : forwarded ?? '').split(',').at(-1)?.trim());
}

function onInternet(address: string): boolean {
  return net.isIP(address) !== 0 && !isBlockedAddress(address);
}

export function crossedInTheOpen(
  { headers }: Pick<http.IncomingMessage, 'headers'>, peer: string, cameInOn: string, kind: YobiApiAddress['kind'] | undefined,
): boolean {
  if (kind === 'tailscale') return false;
  if (kind === 'loopback') return forwardedScheme({ headers }) === 'http' && onInternet(clientAddress(peer, headers['x-forwarded-for']));
  return !onInternet(cameInOn) && onInternet(peer);
}
