import type * as http from 'node:http';
import { PAIR_TOKEN_PATTERN, YOBI_API_ASK_PATH } from '../../shared/yobiApi';
import type { YobiApiKey } from '../../shared/yobiApi';
import { ATTACHMENT_STASH_MAX_BYTES } from '../../shared/types';
import { WEB_HEADER, WEB_PAGE_HEADER, WEB_UPLOADS_AT_ONCE } from '../../shared/webApp';
import type { WebCall, WebIconToken, WebJoin, WebPairRequest, WebSession, WebUpload } from '../../shared/webApp';
import { mimeTypeForName, sanitizeStashName, stashAttachmentBytes } from '../attachmentStash';
import { forwardedScheme } from '../yobiApi/apiPeer';
import { RefusedRequest, keepAlive, readBytes, readJson, sendJson, textOf, writeHead } from '../yobiApi/apiHttp';
import type { WebCalls } from './webCall';
import type { WebEvents } from './webEvents';
import type { WebFiles } from './webFiles';

const PAGE = new RegExp(`^${PAIR_TOKEN_PATTERN}$`);
const SAVED = /^saved\/([0-9a-f-]{36})$/;
const NDJSON = 'application/x-ndjson';
const CALL_MAX = 16 * 1024 * 1024;
const MEMBER_CALL_MAX = 1024 * 1024;
const BEHIND_MAX = 64 * 1024 * 1024;
const COOKIE_S = 400 * 24 * 60 * 60;
const TICKET_S = 2 * 24 * 60 * 60;

export interface WebVisit {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  cameInOn: string;
  port: number;
}

export interface WebJoined {
  join: WebJoin;
  ticket?: string;
  key?: string;
}

export interface WebRoutesDeps {
  calls: WebCalls;
  events: WebEvents;
  files: WebFiles;
  nearby: (visit: WebVisit) => boolean;
  admit: (key: string, visit: WebVisit) => YobiApiKey;
  pair: (request: WebPairRequest, visit: WebVisit) => Promise<string>;
  join: (visit: WebVisit, ticket: string, name?: string) => WebJoined;
  withdraw: (ticket: string) => void;
  leave: (key: string) => void;
  iconToken: (key: string) => string;
  shortcutKey: (key: string) => string;
  memberFile: (person: string, ref: string) => Promise<string | null>;
  onUse: (key: YobiApiKey) => void;
  beatMs: number;
}

const overHttps = ({ req }: WebVisit): boolean => forwardedScheme(req) === 'https';

const cookiePrefix = (visit: WebVisit): string => (overHttps(visit) ? '__Host-' : '');
const cookieName = (visit: WebVisit): string => `${cookiePrefix(visit)}yobi_${visit.port}`;
const ticketName = (visit: WebVisit): string => `${cookiePrefix(visit)}yobi_join_${visit.port}`;

function cookieOf(visit: WebVisit, name: string): string {
  const found = (visit.req.headers.cookie ?? '').split(/; */).find((part) => part.startsWith(`${name}=`));
  return found?.slice(name.length + 1) ?? '';
}

export function webKeyOf(visit: WebVisit): string {
  return cookieOf(visit, cookieName(visit));
}

function setCookie(visit: WebVisit, name: string, value: string, seconds: number): void {
  const secure = overHttps(visit) ? '; Path=/; Secure' : '';
  visit.res.appendHeader('set-cookie', `${name}=${value}; HttpOnly; SameSite=Strict; Max-Age=${value ? seconds : 0}${secure}`);
}

function keepKey(visit: WebVisit, key: string): void {
  setCookie(visit, cookieName(visit), key, COOKIE_S);
}

function nameOf(header: string | string[] | undefined): string {
  try {
    return sanitizeStashName(decodeURIComponent(typeof header === 'string' ? header : ''), '');
  } catch {
    return sanitizeStashName('', '');
  }
}

export class WebRoutes {
  private readonly receiving = new Map<string, number>();
  private readonly sending = new Map<http.ServerResponse, string>();

  constructor(private readonly deps: WebRoutesDeps) {}

  whose(visit: WebVisit): string | null {
    try {
      return this.deps.admit(webKeyOf(visit), visit).id;
    } catch {
      return null;
    }
  }

  async handle(visit: WebVisit, route: string): Promise<void> {
    const { req, res } = visit;
    const { deps } = this;
    if (req.method !== 'GET' && req.headers[WEB_HEADER] !== '1') throw new RefusedRequest(403, 'bad_request');
    if (route === 'POST pair') return this.pair(visit);
    if (route === 'POST join') return this.join(visit);

    const key = webKeyOf(visit);
    const admit = (): YobiApiKey => deps.admit(key, visit);
    const entry = admit();
    if (route === 'GET media') {
      this.endWithDevice(res, entry.id);
      const asked = new URL(req.url ?? '', 'http://yobi').searchParams;
      const named = asked.get('f') ?? '';
      if (!entry.person) return deps.files.media(req, res, named, asked.has('save'));
      const file = await deps.memberFile(entry.person, named);
      admit();
      return deps.files.media(req, res, file ?? '', asked.has('save'));
    }
    const ticket = SAVED.exec(route.replace(/^GET /, ''))?.[1];
    if (ticket && req.method === 'GET') {
      this.endWithDevice(res, entry.id);
      return deps.files.saved(req, res, ticket, entry.id);
    }

    if (req.headers[WEB_HEADER] !== '1') throw new RefusedRequest(403, 'bad_request');
    switch (route) {
      case 'GET session':
        deps.onUse(entry);
        keepKey(visit, key);
        return sendJson(res, 200, {
          name: entry.name,
          ...(entry.person ? { shortcut: '', member: true as const } : { shortcut: `${YOBI_API_ASK_PATH.slice(1)}/${deps.shortcutKey(key)}` }),
          platform: process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux',
        } satisfies WebSession);
      case 'POST call': return this.call(visit, entry, admit);
      case 'GET events': return this.follow(visit, entry);
      case 'POST files':
        if (entry.person) throw new RefusedRequest(404, 'not_found');
        return this.receive(visit, entry, admit);
      case 'POST icon': return sendJson(res, 200, { token: deps.iconToken(key) } satisfies WebIconToken);
      case 'POST leave':
        keepKey(visit, '');
        deps.leave(key);
        return sendJson(res, 200, {});
      default: throw new RefusedRequest(404, 'not_found');
    }
  }

  drop(keyId: string): void {
    this.deps.events.drop(keyId);
    this.deps.files.forget(keyId);
    for (const [res, owner] of this.sending) if (owner === keyId) res.destroy();
  }

  private endWithDevice(res: http.ServerResponse, keyId: string): void {
    this.sending.set(res, keyId);
    res.once('close', () => { this.sending.delete(res); });
  }

  private async pair(visit: WebVisit): Promise<void> {
    const { token, code, name, password } = await readJson(visit.req);
    let before = this.whose(visit);
    const bearer = /^Bearer +(\S+)$/i.exec(visit.req.headers.authorization ?? '')?.[1];
    if (bearer) {
      if (this.deps.admit(bearer, visit).id === before) before = null;
      keepKey(visit, bearer);
    } else {
      const account = name === undefined ? {} : { name: textOf(name), password: typeof password === 'string' ? password : '' };
      keepKey(visit, await this.deps.pair({ token: textOf(token), code: textOf(code), ...account }, visit));
      this.deps.withdraw(cookieOf(visit, ticketName(visit)));
    }
    const left = before;
    if (left) visit.res.once('finish', () => this.deps.events.startOverFor(left));
    return sendJson(visit.res, 200, {});
  }

  private async join(visit: WebVisit): Promise<void> {
    const { name } = await readJson(visit.req);
    if (this.whose(visit)) return sendJson(visit.res, 200, { state: 'allowed' } satisfies WebJoin);
    const { join, ticket, key } = this.deps.join(visit, cookieOf(visit, ticketName(visit)), name === undefined ? undefined : textOf(name));
    if (ticket) setCookie(visit, ticketName(visit), ticket, TICKET_S);
    if (key) keepKey(visit, key);
    return sendJson(visit.res, 200, join);
  }

  private page({ req }: WebVisit): string {
    const page = String(req.headers[WEB_PAGE_HEADER] ?? '');
    if (!PAGE.test(page)) throw new RefusedRequest(400, 'bad_request');
    return page;
  }

  private async call(visit: WebVisit, { person }: YobiApiKey, admit: () => YobiApiKey): Promise<void> {
    const page = this.page(visit);
    const body = await readJson(visit.req, person ? MEMBER_CALL_MAX : CALL_MAX) as Partial<WebCall>;
    if (typeof body.channel !== 'string' || !Array.isArray(body.args) || !Number.isSafeInteger(body.id) || typeof body.start !== 'string') throw new RefusedRequest(400, 'bad_json');
    const call: WebCall = { id: body.id!, start: body.start, channel: body.channel, args: body.args, ...(Array.isArray(body.missing) ? { missing: body.missing } : {}) };
    const reply = await this.deps.calls.run(call, admit(), page, this.deps.nearby(visit));
    admit();
    sendJson(visit.res, 200, reply, {}, visit.req);
  }

  private follow(visit: WebVisit, entry: YobiApiKey): void {
    const { req, res } = visit;
    const page = this.page(visit);
    const since = new URL(req.url ?? '', 'http://yobi').searchParams.get('since') ?? '';
    writeHead(res, 200, NDJSON, { 'x-accel-buffering': 'no' });
    this.endWithDevice(res, entry.id);
    const stop = this.deps.events.follow({
      keyId: entry.id,
      page,
      ...(entry.person ? { ownOnly: true as const } : {}),
      write: (line) => {
        if (res.writableLength > BEHIND_MAX) res.destroy();
        if (!res.destroyed) res.write(line);
      },
      end: () => { res.end(); },
    }, since, this.deps.calls.isPageOf(page, entry.id));
    const still = keepAlive(res, NDJSON, '\n', this.deps.beatMs);
    res.once('close', () => {
      stop();
      still();
    });
  }

  private async receive({ req, res }: WebVisit, { id }: YobiApiKey, admit: () => YobiApiKey): Promise<void> {
    const now = this.receiving.get(id) ?? 0;
    if (now >= WEB_UPLOADS_AT_ONCE) throw new RefusedRequest(409, 'busy');
    this.receiving.set(id, now + 1);
    try {
      const name = nameOf(req.headers['x-file-name']);
      const data = await readBytes(req, ATTACHMENT_STASH_MAX_BYTES);
      admit();
      if (!data.length) throw new RefusedRequest(400, 'bad_request');
      const { path, size, mimeType } = await stashAttachmentBytes({ name, mimeType: mimeTypeForName(name), data });
      admit();
      sendJson(res, 200, { path, name, size, mimeType } satisfies WebUpload);
    } finally {
      const left = (this.receiving.get(id) ?? 1) - 1;
      if (left > 0) this.receiving.set(id, left);
      else this.receiving.delete(id);
    }
  }
}
