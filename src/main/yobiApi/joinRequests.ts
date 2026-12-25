import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import * as net from 'node:net';
import type { WebJoin } from '../../shared/webApp';
import type { YobiApiAddress, YobiApiKey, YobiJoinView } from '../../shared/yobiApi';
import { RefusedRequest } from './apiHttp';
import { apiKeyOf, createApiKey, shownName } from './apiKeys';
import type { KeyGrant } from './apiKeys';
import { clientAddress } from './apiPeer';

export const JOIN_WAIT_MS = 24 * 60 * 60_000;
export const JOIN_AGAIN_MS = 6 * 60 * 60_000;
export const JOINS_WAITING_MAX = 20;
export const JOINS_PER_SOURCE = 3;
export const JOINS_PER_HOUR = 10;
const JOINS_KEPT = 200;

const CHECK_LETTERS = 'ACDEFHJKLMNPRTVWXY';
const HOUR_MS = 60 * 60_000;

type Via = YobiApiAddress['kind'];

interface Join {
  id: string;
  ticket: Buffer;
  name: string;
  device: string;
  check: string;
  via: Via;
  askedAt: number;
  state: 'waiting' | 'allowed' | 'over';
  until: number;
  grant?: KeyGrant;
  made?: { key: string; entry: YobiApiKey };
}

export interface JoinAsk {
  name: unknown;
  device: string;
  via: Via;
  source: string | null;
}

function hash(text: string): Buffer {
  return createHash('sha256').update(text, 'utf8').digest();
}

export function joinSource(remote: string | undefined, forwarded: string | string[] | undefined): string | null {
  const address = clientAddress(remote, forwarded);
  if (net.isIPv4(address)) return address;
  if (!net.isIPv6(address)) return null;
  const [head, tail] = address.split('%')[0].split('::');
  const front = head ? head.split(':') : [];
  const back = tail ? tail.split(':') : [];
  const groups = tail === undefined ? front : [...front, ...Array<string>(Math.max(0, 8 - front.length - back.length)).fill('0'), ...back];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

export class JoinRequests {
  private readonly joins = new Map<string, Join>();
  private readonly asked = new Map<string, number[]>();
  private where = '';

  constructor(private readonly now: () => number = Date.now) {}

  ask({ name, device, via, source }: JoinAsk): string {
    this.sweep();
    const shown = shownName(name);
    if (!shown) throw new RefusedRequest(400, 'bad_request');
    if (source !== null && this.since(source, JOIN_AGAIN_MS).length >= JOINS_PER_SOURCE) throw new RefusedRequest(429, 'join_wait');
    if (this.in('waiting').length >= JOINS_WAITING_MAX || this.since('', HOUR_MS).length >= JOINS_PER_HOUR) throw new RefusedRequest(429, 'join_full');
    const now = this.now();
    for (const by of source === null ? [''] : ['', source]) this.asked.set(by, [...(this.asked.get(by) ?? []), now]);
    const ticket = randomBytes(32).toString('base64url');
    const id = randomUUID();
    this.joins.set(id, { id, ticket: hash(ticket), name: shown, device, check: this.newCheck(), via, askedAt: now, state: 'waiting', until: now + JOIN_WAIT_MS });
    return ticket;
  }

  stands(ticket: string): { join: WebJoin; key?: string } {
    this.sweep();
    const join = this.find(ticket);
    if (!join) return { join: { state: 'none' } };
    if (join.state === 'waiting') return { join: { state: 'waiting', name: join.name, check: join.check } };
    if (join.state === 'over') return { join: { state: 'over', againAt: new Date(join.until).toISOString() } };
    if (!join.made) {
      const { key, entry } = createApiKey(join.device, join.grant);
      join.made = { key, entry: { ...entry, id: join.id } };
    }
    return { join: { state: 'allowed' }, key: join.made.key };
  }

  allow(id: string, as: { person: string } | 'me'): boolean {
    this.sweep();
    const join = this.joins.get(id);
    if (join?.state !== 'waiting') return false;
    join.state = 'allowed';
    join.until = this.now() + JOIN_WAIT_MS;
    join.grant = { ...(as === 'me' ? { access: 'full' } : { access: 'member', person: as.person }), ...(join.via === 'lan' ? { plainOk: true } : {}) };
    return true;
  }

  isWaiting(id: string): boolean {
    this.sweep();
    return this.joins.get(id)?.state === 'waiting';
  }

  drop(id?: string): void {
    for (const join of id === undefined ? this.in('waiting') : [this.joins.get(id)]) if (join) this.end(join);
  }

  forget(person: string): void {
    for (const join of this.in('allowed')) if (join.grant?.person === person) this.end(join);
  }

  made(key: string): YobiApiKey | null {
    this.sweep();
    return apiKeyOf(this.in('allowed').flatMap(({ made }) => made?.entry ?? []), key);
  }

  settled(keyId: string): void {
    this.joins.delete(keyId);
  }

  withdraw(ticket: string): boolean {
    const join = this.find(ticket);
    return join !== undefined && join.state !== 'over' && this.joins.delete(join.id);
  }

  keepOnlyAt(where: string): void {
    if (this.where !== where) this.joins.clear();
    this.where = where;
  }

  list(): YobiJoinView[] {
    this.sweep();
    return [...this.in('waiting'), ...this.in('allowed')].map(({ id, name, device, check, via, askedAt, grant }) => ({
      id, name, device, check, via, askedAt: new Date(askedAt).toISOString(), ...(grant ? (grant.person ? { person: grant.person } : { me: true as const }) : {}),
    }));
  }

  private find(ticket: string): Join | undefined {
    const given = hash(ticket);
    return ticket ? [...this.joins.values()].find((one) => timingSafeEqual(one.ticket, given)) : undefined;
  }

  private in(state: Join['state']): Join[] {
    return [...this.joins.values()].filter((join) => join.state === state);
  }

  private end(join: Join): void {
    join.state = 'over';
    join.until = this.now() + JOIN_AGAIN_MS;
    delete join.grant;
    delete join.made;
  }

  private sweep(): void {
    const now = this.now();
    for (const [id, join] of this.joins) if (join.until <= now) this.joins.delete(id);
    const over = this.in('over');
    for (const { id } of over.slice(0, Math.max(0, over.length - JOINS_KEPT))) this.joins.delete(id);
    for (const by of [...this.asked.keys()]) {
      const recent = this.since(by, JOIN_AGAIN_MS);
      if (recent.length) this.asked.set(by, recent);
      else this.asked.delete(by);
    }
  }

  private since(by: string, ms: number): number[] {
    const from = this.now() - ms;
    return (this.asked.get(by) ?? []).filter((at) => at > from);
  }

  private newCheck(): string {
    const letters = (): string => Array.from({ length: 3 }, () => CHECK_LETTERS[randomInt(CHECK_LETTERS.length)]).join('');
    for (;;) {
      const check = `${letters()}-${letters()}`;
      if (![...this.joins.values()].some((join) => join.check === check)) return check;
    }
  }
}
