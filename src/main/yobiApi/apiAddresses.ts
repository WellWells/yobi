import * as os from 'node:os';
import { YOBI_API_LOOPBACK } from '../../shared/yobiApi';
import type { YobiApiAddress, YobiHomeAddress } from '../../shared/yobiApi';

export type Interfaces = NodeJS.Dict<os.NetworkInterfaceInfo[]>;

const TAILSCALE_IPV6 = 'fd7a:115c:a1e0:';
const VIRTUAL = /virtualbox|vboxnet|vmware|vmnet|vethernet|hyper-v|\bwsl\b|docker|^(?:br-|veth|virbr|bridge\d)/i;
const HOME = /^(?:192\.168|10|172\.(?:1[6-9]|2\d|3[01]))\./;

const NO_PHONE = 3;

interface Found extends YobiApiAddress {
  name: string;
  rank: number;
}

function numberOf(address: string): number {
  return address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
}

function homeRank(name: string, address: string, netmask: string): number {
  const size = 2 ** 32 - numberOf(netmask);
  if (size <= 4 || (VIRTUAL.test(name) && numberOf(address) % size === 1)) return NO_PHONE;
  return HOME.test(address) ? 1 : 2;
}

function found(interfaces: Interfaces): Found[] {
  return Object.entries(interfaces).flatMap(([name, entries = []]) => {
    const tailscale = /^tailscale/i.test(name) || entries.some((entry) => entry.address.toLowerCase().startsWith(TAILSCALE_IPV6));
    return entries
      .filter((entry) => !entry.internal && entry.family === 'IPv4' && !entry.address.startsWith('169.254.'))
      .map(({ address, netmask }): Found => (tailscale
        ? { address, name, kind: 'tailscale', rank: 0 }
        : { address, name, kind: 'lan', rank: homeRank(name, address, netmask) }));
  }).sort((a, b) => a.rank - b.rank);
}

export function apiAddresses(interfaces: Interfaces = os.networkInterfaces()): YobiApiAddress[] {
  return [
    ...found(interfaces).map(({ address, kind }): YobiApiAddress => ({ address, kind })),
    { address: YOBI_API_LOOPBACK, kind: 'loopback' },
  ];
}

export function homeAddresses(inUse: string, interfaces: Interfaces = os.networkInterfaces()): YobiHomeAddress[] {
  return found(interfaces)
    .filter(({ address, kind, rank }) => kind === 'lan' && (rank < NO_PHONE || address === inUse))
    .sort((a, b) => Number(b.address === inUse) - Number(a.address === inUse))
    .map(({ address, name }) => ({ address, name }));
}

export function isHere(address: string, interfaces: Interfaces = os.networkInterfaces()): boolean {
  return kindByAddress(address) === 'loopback'
    || Object.values(interfaces).some((entries) => entries?.some((entry) => entry.address.toLowerCase() === address));
}

export function kindByAddress(address: string): YobiApiAddress['kind'] | undefined {
  if (address === YOBI_API_LOOPBACK || address === '::1') return 'loopback';
  return address.startsWith(TAILSCALE_IPV6) ? 'tailscale' : undefined;
}

export function originOf(host: string, port: number): string {
  return `http://${host.includes(':') ? `[${host}]` : host}:${port}`;
}
