import { YOBI_API_ASK_PATH, YOBI_API_LOOPBACK, joinWaits, loginNameOf, loginProblem, plainAddress } from '../../shared/yobiApi';
import type {
  IssuedYobiApiKey, LoginProblem, YobiApiAddress, YobiApiConfig, YobiApiKey, YobiApiSnapshot, YobiApiStatus, YobiConnectRequest, YobiConnectResult, YobiJoinAs,
} from '../../shared/yobiApi';
import type { Person } from '../../shared/people';
import type { WebLook, WebPairRequest } from '../../shared/webApp';
import { withPerson } from '../people/peopleConfig';
import { WebRoutes } from '../webClient/webRoutes';
import type { WebJoined, WebRoutesDeps, WebVisit } from '../webClient/webRoutes';
import { BotRetry } from '../botChat/botRetry';
import { apiAddresses, homeAddresses, isHere, kindByAddress, originOf } from './apiAddresses';
import type { Interfaces } from './apiAddresses';
import { createYobiAsk } from './apiAsk';
import type { ApiRun } from './apiAsk';
import { grantedFlowIds } from './apiConfig';
import type { ApiFlowRun } from './apiFlows';
import { RefusedRequest } from './apiHttp';
import { ApiJobs, PHONE_BEAT_MS } from './apiJobs';
import { apiKeyOf, askKeyOf, createApiKey, freeName, hashApiKey, shortcutKeyOf, shownName } from './apiKeys';
import type { KeyGrant } from './apiKeys';
import type { ApiMcpSources } from './apiMcp';
import { cameThroughProxy, crossedInTheOpen } from './apiPeer';
import type { ApiRate } from './apiRate';
import { ApiServer } from './apiServer';
import { JoinRequests, joinSource } from './joinRequests';
import { Pairing, deviceName } from './pairing';
import { Passwords, hashPassword } from './passwords';

const LAST_USED_EVERY_MS = 60_000;
const LOGIN_KEYS_MAX = 20;
const OWN_NAME = /^(?:(?!localhost$)[^.:]+|.+\.(?:ts\.net|local|lan|home\.arpa))$/;

export interface ApiRuntimeDeps {
  getConfig: () => YobiApiConfig;
  save: (patch: Partial<YobiApiConfig>) => void;
  run: ApiRun;
  runFlow: ApiFlowRun;
  mcp: ApiMcpSources;
  rate: ApiRate;
  say: (key: string) => string;
  onLog: (message: string) => void;
  onChange: (snapshot: YobiApiSnapshot) => void;
  web: Pick<WebRoutesDeps, 'calls' | 'events' | 'files' | 'memberFile'> & {
    root: string;
    look: () => Omit<WebLook, 'password' | 'join'>;
    stopAll: (keyId: string) => void;
  };
  people: {
    list: () => readonly Person[];
    save: (people: Person[]) => void;
    changed: (id: string, less: boolean) => void;
    removed: (id: string) => void;
    asking: (waiting: () => number) => void;
  };
  interfaces?: () => Interfaces;
}

function errorCode(err: unknown): string {
  return String((err as { code?: unknown } | null)?.code ?? '');
}

export class ApiRuntime {
  private readonly server: ApiServer;
  private readonly retry: BotRetry;
  private readonly pairing = new Pairing(Date.now, () => this.deps.onChange(this.snapshot()));
  private readonly joins = new JoinRequests();
  private readonly passwords = new Passwords(() => this.deps.getConfig().logins);
  private paired: { pairing: string; keyId: string } | null = null;
  private status: YobiApiStatus = 'off';
  private error = '';
  private readonly listening = new Map<string, number>();
  private readonly kinds = new Map<string, YobiApiAddress['kind']>();
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: ApiRuntimeDeps) {
    const { run, runFlow, rate } = deps;
    const { root, calls, events, files, look, memberFile } = deps.web;
    const keys = (): YobiApiKey[] => deps.getConfig().keys;
    const onUse = (key: YobiApiKey): void => this.noteUse(key);
    this.server = new ApiServer({
      jobs: new ApiJobs(),
      rate,
      askKeyOf: (key) => askKeyOf(keys(), key),
      onUse,
      ask: createYobiAsk(run),
      runFlow,
      mcp: deps.mcp,
      say: deps.say,
      onLog: deps.onLog,
      pageRoot: root,
      look: () => ({ ...look(), password: deps.getConfig().logins.length > 0, join: this.joinable() }),
      movedTo: (visit) => this.movedTo(visit),
      inTheOpen: (visit) => this.inTheOpen(visit),
      web: new WebRoutes({
        calls,
        events,
        files,
        memberFile,
        nearby: ({ req, cameInOn }) => this.kindOf(cameInOn) !== 'loopback' && !cameThroughProxy(req),
        admit: (key, visit) => this.admit(key, visit),
        pair: (request, visit) => this.pair(request, visit),
        join: (visit, ticket, name) => this.join(visit, ticket, name),
        withdraw: (ticket) => { if (this.joins.withdraw(ticket)) this.deps.onChange(this.snapshot()); },
        leave: (key) => this.removeKey(apiKeyOf(keys(), key)?.id ?? ''),
        iconToken: (key) => this.pairing.icon(apiKeyOf(keys(), key)?.id ?? '', key),
        shortcutKey: (key) => this.shortcutKey(key),
        onUse,
        beatMs: PHONE_BEAT_MS,
      }),
    });
    this.retry = new BotRetry({ connect: () => this.syncWithConfig(), isUp: () => this.status === 'running' });
  }

  syncWithConfig(): Promise<void> {
    this.pairing.keepOnlyAt(this.where());
    this.joinable();
    this.queue = this.queue.then(() => this.connect(), () => this.connect());
    return this.queue;
  }

  recheck(): void {
    const { enabled, host } = this.deps.getConfig();
    if (!enabled || this.status === 'error') return;
    if (isHere(host, this.deps.interfaces?.()) !== this.listening.has(host)) void this.syncWithConfig();
  }

  async shutdown(): Promise<void> {
    this.retry.stop();
    await this.server.stop();
  }

  createKey(name: unknown): IssuedYobiApiKey {
    const { host, port } = this.deps.getConfig();
    const { key, entry } = this.addKey(shownName(name) || this.deps.say('api.program.unnamed'), { kind: 'program' });
    return {
      id: entry.id,
      name: entry.name,
      key,
      askUrl: `${originOf(YOBI_API_LOOPBACK, port)}${YOBI_API_ASK_PATH}`,
      ...(host === YOBI_API_LOOPBACK ? {} : { phoneAskUrl: `${originOf(host, port)}${YOBI_API_ASK_PATH}` }),
    };
  }

  renameKey(id: string, name: unknown): void {
    const shown = shownName(name);
    if (!shown) return;
    this.deps.save({ keys: this.deps.getConfig().keys.map((key) => (key.id === id ? { ...key, name: shown } : key)) });
    this.deps.onChange(this.snapshot());
  }

  grantFlow(id: string, flowId: unknown, granted: boolean): void {
    if (typeof flowId !== 'string' || !flowId.trim()) return;
    const change = ({ flows, ...key }: YobiApiKey): YobiApiKey => {
      const next = grantedFlowIds([...(flows ?? []).filter((one) => one !== flowId.trim()), ...(granted ? [flowId] : [])]);
      return next.length > 0 ? { ...key, flows: next } : key;
    };
    this.deps.save({ keys: this.deps.getConfig().keys.map((key) => (key.id === id ? change(key) : key)) });
    this.deps.onChange(this.snapshot());
  }

  removeKey(id: string): void {
    this.deps.save({ keys: this.deps.getConfig().keys.filter((key) => key.id !== id) });
    this.pairing.forget(id);
    this.server.drop(id);
    this.deps.web.stopAll(id);
    this.deps.onChange(this.snapshot());
  }

  savePerson(id: string | null, patch: unknown): string | null {
    const before = this.deps.people.list();
    const saved = withPerson(before, id, patch);
    if (!saved) return null;
    this.deps.people.save(saved.people);
    const was = before.find((person) => person.id === saved.id);
    const now = saved.people.find((person) => person.id === saved.id);
    if (was && now) {
      const less = was.models.some((url) => !now.models.includes(url)) || was.connectors.some((one) => !now.connectors.includes(one));
      this.deps.people.changed(saved.id, less);
    }
    this.deps.onChange(this.snapshot());
    return saved.id;
  }

  removePerson(id: string): void {
    const before = this.deps.people.list();
    if (!before.some((person) => person.id === id)) return;
    this.deps.people.save(before.filter((person) => person.id !== id));
    this.joins.forget(id);
    this.deps.save({ logins: this.deps.getConfig().logins.filter((login) => login.person !== id) });
    for (const key of this.deps.getConfig().keys) if (key.person === id) this.removeKey(key.id);
    this.deps.people.removed(id);
    this.deps.onChange(this.snapshot());
  }

  allowJoin(id: string, as: YobiJoinAs): boolean {
    if (!this.joins.isWaiting(id)) return false;
    if ('me' in as) {
      if (!this.joins.allow(id, 'me')) return false;
    } else {
      const person = 'add' in as ? this.savePerson(null, as.add) : this.knows(as.person) ? as.person : null;
      if (!person || !this.joins.allow(id, { person })) return false;
    }
    this.deps.onLog(`[yobi-api] let in one who asked${'me' in as ? ', as the user’s own device' : ''}`);
    this.deps.onChange(this.snapshot());
    return true;
  }

  dropJoin(id?: string): void {
    this.joins.drop(id);
    if (this.deps.getConfig().keys.some((key) => key.id === id)) this.removeKey(id ?? '');
    this.deps.onChange(this.snapshot());
  }

  async setLogin(login: { name: string; password: string } | null, person?: string): Promise<LoginProblem | null> {
    const taken = (): boolean => this.deps.getConfig().logins.some((one) => one.person !== person && loginNameOf(one.name) === loginNameOf(login?.name ?? ''));
    const refused = (): LoginProblem | null => (person !== undefined && !this.knows(person) ? 'gone' : login && taken() ? 'taken' : null);
    const problem = refused() ?? (login && loginProblem(login.name, login.password));
    if (problem) return problem;
    const hash = login ? await hashPassword(login.password) : '';
    const late = refused();
    if (late) return late;
    const others = this.deps.getConfig().logins.filter((one) => one.person !== person);
    this.deps.save({ logins: login ? [...others, { name: login.name.normalize('NFKC').trim(), ...(person ? { person } : {}), hash }] : others });
    for (const key of this.signedIn(person)) this.removeKey(key.id);
    this.deps.onLog(`[yobi-api] ${login ? 'set' : 'removed'} the account of ${person ? 'a person' : 'the user'}`);
    this.deps.onChange(this.snapshot());
    return null;
  }

  private signedIn(person: string | undefined): YobiApiKey[] {
    return this.deps.getConfig().keys.filter((key) => key.password && key.person === person);
  }

  async connectPhone({ lan, person }: YobiConnectRequest): Promise<YobiConnectResult> {
    this.endPairing();
    if (person !== undefined && !this.knows(person)) {
      return { state: 'error', message: this.deps.say('api.error.personGone'), snapshot: this.snapshot() };
    }
    const addresses = this.addresses();
    const { host: saved, keys } = this.deps.getConfig();
    const cutsOff = (at: string[]): boolean =>
      saved !== YOBI_API_LOOPBACK && !at.includes(saved) && keys.some(({ kind }) => kind !== 'program');
    const tailscale = addresses.filter(({ kind }) => kind === 'tailscale').map(({ address }) => address);
    const chosen = addresses.find(({ address, kind }) => address === lan?.address && kind !== 'loopback');
    if (!chosen && !tailscale.length) {
      const home = homeAddresses(saved, this.deps.interfaces?.());
      const snapshot = this.snapshot();
      return home.length
        ? { state: 'askLan', addresses: home, cutsOff: cutsOff(home.map(({ address }) => address)), snapshot }
        : { state: 'noNetwork', snapshot };
    }
    const host = chosen?.address ?? (tailscale.includes(saved) ? saved : tailscale[0]);
    this.deps.save({ enabled: true, host });
    const where = this.where();
    await this.syncWithConfig();
    if (this.status !== 'running' || this.where() !== where) {
      return { state: 'error', message: this.error || this.deps.say('api.error.start'), snapshot: this.snapshot() };
    }
    const { id, token, code, expiresAt } = this.pairing.begin(this.grantAt(host, person), where);
    this.paired = null;
    return {
      state: 'ready',
      pairing: { id, url: `${where}/#pair=${token}`, linkUrl: `${where}/#link=${token}`, homeUrl: where, code, expiresAt },
      cutsOff: cutsOff([host]),
      snapshot: this.snapshot(),
    };
  }

  endPairing(id?: string): void {
    this.pairing.end(id);
    if (!id || this.paired?.pairing === id) this.paired = null;
  }

  snapshot(): YobiApiSnapshot {
    const { enabled, host, port, targetUrl, logins, joinRequests, keys } = this.deps.getConfig();
    const addresses = this.addresses();
    const hostKind = this.kindOf(host);
    const phone = this.paired && keys.find(({ id }) => id === this.paired?.keyId);
    return {
      enabled,
      host,
      port,
      targetUrl,
      logins: logins.map(({ hash: _hash, ...login }) => login),
      joinRequests,
      joins: this.joins.list(),
      status: this.status,
      ...(this.error ? { error: this.error } : {}),
      addresses,
      ...(hostKind ? { hostKind } : {}),
      ...(this.status === 'running' && host !== YOBI_API_LOOPBACK ? { homeUrl: originOf(host, port) } : {}),
      keys: keys.map(({ id, name, kind, access, person, password, flows, createdAt, lastUsedAt }) => ({
        id, name, kind: kind ?? 'phone', access: access ?? 'ask', ...(person ? { person } : {}), ...(password ? { password } : {}), ...(flows ? { flows } : {}), createdAt, ...(lastUsedAt ? { lastUsedAt } : {}),
      })),
      people: this.deps.people.list().map(({ prefs: _own, ...person }) => person),
      ...(this.paired && phone ? { paired: { pairing: this.paired.pairing, name: phone.name } } : {}),
      ...(this.pairing.spent ? { spentPairing: this.pairing.spent } : {}),
    };
  }

  private addKey(name: string, grant: KeyGrant): { key: string; entry: YobiApiKey } {
    const { keys } = this.deps.getConfig();
    const made = createApiKey(name, grant);
    this.deps.save({ keys: [...keys, made.entry] });
    this.deps.onLog(`[yobi-api] made a key for ${made.entry.name}`);
    this.deps.onChange(this.snapshot());
    return made;
  }

  private admit(key: string, { cameInOn }: WebVisit): YobiApiKey {
    const joined = this.joins.made(key);
    const entry = apiKeyOf(this.deps.getConfig().keys, key) ?? joined;
    if (!entry) throw new RefusedRequest(401, 'invalid_key');
    if (entry.access === 'member' ? !this.knows(entry.person) : entry.access !== 'full') {
      throw entry.access === 'member' ? new RefusedRequest(401, 'invalid_key') : new RefusedRequest(403, 'ask_only');
    }
    if (!entry.plainOk && this.kindOf(cameInOn) !== 'tailscale' && this.kindOf(cameInOn) !== 'loopback') throw new RefusedRequest(403, 'plain');
    return entry === joined ? this.settle(entry) : entry;
  }

  private settle(made: YobiApiKey): YobiApiKey {
    const { keys } = this.deps.getConfig();
    const entry = { ...made, name: freeName(made.name, keys) };
    this.deps.save({ keys: [...keys, entry] });
    this.joins.settled(made.id);
    this.deps.onLog(`[yobi-api] made a key for ${entry.name}`);
    this.deps.onChange(this.snapshot());
    return entry;
  }

  private joinable(): boolean {
    const where = this.deps.getConfig().joinRequests ? this.where() : '';
    this.joins.keepOnlyAt(where);
    return where !== '';
  }

  private join({ req, cameInOn }: WebVisit, ticket: string, name?: string): WebJoined {
    if (!this.joinable()) throw new RefusedRequest(404, 'not_found');
    const stands = this.joins.stands(ticket);
    if (stands.join.state !== 'none' || name === undefined) return stands;
    const given = this.joins.ask({
      name,
      device: deviceName(req.headers['user-agent'] ?? '', this.deps.say),
      via: this.kindOf(cameInOn) ?? 'lan',
      source: joinSource(req.socket.remoteAddress, req.headers['x-forwarded-for']),
    });
    this.deps.onChange(this.snapshot());
    this.deps.people.asking(() => this.joins.list().filter(joinWaits).length);
    return { ...this.joins.stands(given), ticket: given };
  }

  private peerOf({ req }: Pick<WebVisit, 'req'>): string {
    return plainAddress(req.socket.remoteAddress);
  }

  private inTheOpen({ req, cameInOn }: WebVisit): boolean {
    return crossedInTheOpen(req, this.peerOf({ req }), cameInOn, this.kindOf(cameInOn));
  }

  private movedTo({ req, cameInOn, port }: WebVisit): string {
    const { host } = this.deps.getConfig();
    if (cameThroughProxy(req) || cameInOn !== host || this.kindOf(cameInOn) === 'loopback') return '';
    const asked = URL.parse(`http://${req.headers.host ?? ''}`);
    if (!asked || Number(asked.port || 80) !== port || !OWN_NAME.test(asked.hostname.replace(/\.$/, ''))) return '';
    return `${originOf(host, port)}/`;
  }

  private grantAt(host: string, person?: string): KeyGrant {
    return { ...(person ? { access: 'member', person } : { access: 'full' }), ...(this.kindOf(host) === 'lan' ? { plainOk: true } : {}) };
  }

  private knows(person: string | undefined): boolean {
    return this.deps.people.list().some(({ id }) => id === person);
  }

  private async pair(request: WebPairRequest, visit: WebVisit): Promise<string> {
    const userAgent = visit.req.headers['user-agent'] ?? '';
    const name = (): string => freeName(deviceName(userAgent, this.deps.say), this.deps.getConfig().keys);
    if (request.name !== undefined) {
      const { req, cameInOn } = visit;
      const { person } = await this.passwords.signIn(request.name, request.password ?? '', joinSource(req.socket.remoteAddress, req.headers['x-forwarded-for']));
      if (person !== undefined && !this.knows(person)) throw new RefusedRequest(403, 'login_wrong');
      const theirs = this.signedIn(person).sort((a, b) => (a.lastUsedAt ?? a.createdAt).localeCompare(b.lastUsedAt ?? b.createdAt));
      for (const { id } of theirs.slice(0, Math.max(0, theirs.length - LOGIN_KEYS_MAX + 1))) this.removeKey(id);
      return this.addKey(name(), { ...this.grantAt(cameInOn, person), password: true }).key;
    }
    const { keys } = this.deps.getConfig();
    const signedIn = this.pairing.signIn(request);
    if ('key' in signedIn) {
      if (!apiKeyOf(keys, signedIn.key)) throw new RefusedRequest(403, 'pair_wrong');
      return signedIn.key;
    }
    if (signedIn.grant.person && !this.knows(signedIn.grant.person)) throw new RefusedRequest(410, 'pair_over');
    const { key, entry } = this.addKey(name(), signedIn.grant);
    this.paired = { pairing: signedIn.pairing, keyId: entry.id };
    this.deps.onChange(this.snapshot());
    return key;
  }

  private shortcutKey(key: string): string {
    const { keys } = this.deps.getConfig();
    const entry = apiKeyOf(keys, key);
    if (entry?.access !== 'full') return key;
    const shortcut = shortcutKeyOf(key);
    const askHash = hashApiKey(shortcut);
    if (entry.askHash !== askHash) this.deps.save({ keys: keys.map((one) => (one.id === entry.id ? { ...one, askHash } : one)) });
    return shortcut;
  }

  private where(): string {
    const { enabled, host, port } = this.deps.getConfig();
    return enabled ? originOf(host, port) : '';
  }

  private addresses(): YobiApiAddress[] {
    const addresses = apiAddresses(this.deps.interfaces?.());
    for (const { address, kind } of addresses) this.kinds.set(address, kind);
    return addresses;
  }

  private kindOf(address: string): YobiApiAddress['kind'] | undefined {
    return kindByAddress(address) ?? this.kinds.get(address);
  }

  private async connect(): Promise<void> {
    const { enabled, host, port } = this.deps.getConfig();
    const wanted = enabled ? [...new Set([YOBI_API_LOOPBACK, host])] : [];
    const leaving = [...this.listening].filter(([address, at]) =>
      at !== port || !wanted.includes(address) || !isHere(address, this.deps.interfaces?.()));
    await Promise.all(leaving.map(([address]) => {
      this.listening.delete(address);
      return this.server.stop(address);
    }));
    if (!enabled) {
      this.retry.stop();
      this.show('off');
      return;
    }
    for (const address of wanted) {
      if (this.listening.has(address)) continue;
      try {
        await this.server.start(address, port);
      } catch (err: unknown) {
        this.failed(address, port, err);
        return;
      }
      this.listening.set(address, port);
      this.deps.onLog(`[yobi-api] listening on ${address}:${port}`);
    }
    this.addresses();
    this.retry.connected();
    this.show('running');
  }

  private failed(address: string, port: number, err: unknown): void {
    const away = errorCode(err) === 'EADDRNOTAVAIL';
    const reason = this.deps.say(away ? 'api.error.addressAway' : errorCode(err) === 'EADDRINUSE' ? 'api.error.portTaken' : 'api.error.start');
    if (this.error !== reason) this.deps.onLog(`⚠️ [yobi-api] could not listen on ${address}:${port}: ${err instanceof Error ? err.message : String(err)}`);
    if (away) this.retry.failed();
    else this.retry.stop();
    this.show(away ? 'reconnecting' : 'error', reason);
  }

  private show(status: YobiApiStatus, error = ''): void {
    if (this.status === status && this.error === error) return;
    this.status = status;
    this.error = error;
    this.deps.onChange(this.snapshot());
  }

  private noteUse({ id }: YobiApiKey): void {
    const { keys } = this.deps.getConfig();
    const now = Date.now();
    const last = Date.parse(keys.find((key) => key.id === id)?.lastUsedAt ?? '');
    if (now - last < LAST_USED_EVERY_MS) return;
    const lastUsedAt = new Date(now).toISOString();
    this.deps.save({ keys: keys.map((key) => (key.id === id ? { ...key, lastUsedAt } : key)) });
    this.deps.onChange(this.snapshot());
  }
}
