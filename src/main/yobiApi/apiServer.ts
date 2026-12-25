import * as http from 'node:http';
import { API_KEY_PATTERN, YOBI_API_ASK_PATH, YOBI_API_MCP_PATH, YOBI_API_RUN_PATH, plainAddress } from '../../shared/yobiApi';
import { ADDRESS_BYTES_MAX, carriedSearch } from '../../shared/addressArgs';
import { fillTemplate } from '../../shared/fillTemplate';
import type { YobiApiKey } from '../../shared/yobiApi';
import { WEB_API_PATH } from '../../shared/webApp';
import type { WebError, WebLook } from '../../shared/webApp';
import type { WebRoutes, WebVisit } from '../webClient/webRoutes';
import type { YobiAsk } from './apiAsk';
import { givenTo } from './apiFlows';
import type { ApiFlowRun, FlowRunRefusal } from './apiFlows';
import { spokenText } from './apiSpeech';
import { RefusedRequest, keepAlive, readJson, send, sendJson, textOf } from './apiHttp';
import { PHONE_BEAT_MS } from './apiJobs';
import type { ApiJobs } from './apiJobs';
import { ApiMcp } from './apiMcp';
import type { ApiMcpSources } from './apiMcp';
import type { ApiRate } from './apiRate';
import { ApiRoom, KEY_AT_ONCE, PAGE_FILES_AT_ONCE, STRANGERS_AT_ONCE, brakedLog } from './apiRoom';
import { pageFiles } from './pageFiles';

const PHONE_PATH = new RegExp(`^${YOBI_API_ASK_PATH}/(${API_KEY_PATTERN})$`);
const PHONE_RUN_PATH = new RegExp(`^${YOBI_API_RUN_PATH}/(${API_KEY_PATTERN})$`);
const RUN_STATUS: Record<FlowRunRefusal, number> = { unknown_flow: 404, not_runnable: 403, bad_values: 400, missing_values: 400, failed: 502 };
const PHONE_SAYS: Readonly<Record<string, string>> = { invalid_key: 'api.say.invalidKey', busy: 'api.say.tooMany', exposed: 'web.signIn.problem.exposed' };
const BEARER = new RegExp(`^Bearer +(${API_KEY_PATTERN})$`, 'i');

export const PHONE_TEXT_MAX = 2_000;
const CLOSE_TIMEOUT_MS = 2_000;
const BEAT = '\u200B';
const BODY_MS = 15_000;
const UPLOAD_MS = 15 * 60_000;
const PAGE_SEND_MS = 5 * 60_000;
const CONNECTIONS_MAX = 2_048;

export interface ApiServerDeps {
  jobs: ApiJobs;
  rate: ApiRate;
  askKeyOf: (key: string) => YobiApiKey | null;
  onUse: (key: YobiApiKey) => void;
  ask: YobiAsk;
  runFlow: ApiFlowRun;
  mcp: ApiMcpSources;
  say: (key: string) => string;
  onLog: (message: string) => void;
  pageRoot: string;
  look: () => WebLook;
  movedTo: (visit: WebVisit) => string;
  inTheOpen: (visit: WebVisit) => boolean;
  web: WebRoutes;
  beatMs?: number;
  bodyMs?: number;
}

function bearerOf(req: http.IncomingMessage): string | undefined {
  return BEARER.exec(req.headers.authorization ?? '')?.[1];
}

function sendText(res: http.ServerResponse, status: number, text: string): void {
  send(res, status, 'text/plain', text);
}

export class ApiServer {
  private readonly servers = new Map<string, http.Server>();
  private readonly programs = new Map<string, AbortController>();
  private readonly flowRuns = new Map<string, AbortController>();
  private readonly tools: ApiMcp;
  private readonly files: ReturnType<typeof pageFiles>;
  private readonly room = new ApiRoom();
  private readonly logStranger: (line: string) => void;

  constructor(private readonly deps: ApiServerDeps) {
    this.files = pageFiles(deps.pageRoot, deps.look);
    this.logStranger = brakedLog(deps.onLog);
    this.tools = new ApiMcp({
      ...deps.mcp,
      ask: (key, question, stop) => this.askOnce(key, question, stop),
      run: (key, flow, inputs) => this.runOnce(key, flow, inputs),
      onUse: deps.onUse,
      onLog: deps.onLog,
    });
  }

  start(host: string, port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = http.createServer({ maxHeaderSize: ADDRESS_BYTES_MAX }, (req, res) => { void this.handle(req, res); });
      server.headersTimeout = 10_000;
      server.requestTimeout = 0;
      server.maxConnections = CONNECTIONS_MAX;
      server.once('error', reject);
      server.listen({ host, port, exclusive: true }, () => {
        server.removeListener('error', reject);
        server.on('error', (err: Error) => this.deps.onLog(`[yobi-api] server error: ${err.message}`));
        this.servers.set(host, server);
        resolve();
      });
    });
  }

  port(): number {
    const address = this.servers.values().next().value?.address();
    return address && typeof address === 'object' ? address.port : 0;
  }

  async stop(host?: string): Promise<void> {
    const stopping = [...this.servers].filter(([address]) => host === undefined || address === host);
    await Promise.all(stopping.map(([address, server]) => {
      this.servers.delete(address);
      return new Promise<void>((resolve) => {
        const timer = setTimeout(() => { server.closeAllConnections(); resolve(); }, CLOSE_TIMEOUT_MS);
        server.close(() => { clearTimeout(timer); resolve(); });
        server.closeIdleConnections();
      });
    }));
  }

  drop(keyId: string): void {
    this.deps.jobs.stop(keyId);
    this.programs.get(keyId)?.abort();
    this.flowRuns.get(keyId)?.abort();
    this.tools.drop(keyId);
    this.deps.web.drop(keyId);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const path = (req.url ?? '').split('?')[0];
    const askKey = PHONE_PATH.exec(path)?.[1];
    const runKey = PHONE_RUN_PATH.exec(path)?.[1];
    const phoneKey = askKey ?? runKey;
    try {
      const visit: WebVisit = { req, res, cameInOn: plainAddress(req.socket.localAddress), port: req.socket.localPort ?? 0 };
      this.makeRoom(visit, path, phoneKey ?? bearerOf(req));
      if (path.startsWith('/api/') && this.deps.inTheOpen(visit)) throw new RefusedRequest(403, 'exposed');
      if (askKey) return await this.phone(req, res, askKey);
      if (runKey) return await this.phoneRun(req, res, runKey);
      if (path === YOBI_API_ASK_PATH) return await this.program(req, res);
      if (path === YOBI_API_RUN_PATH) return await this.programRun(req, res);
      if (path === YOBI_API_MCP_PATH) return await this.mcp(req, res);
      if (path.startsWith(WEB_API_PATH)) return await this.deps.web.handle(visit, `${req.method} ${path.slice(WEB_API_PATH.length)}`);
      const movedTo = req.method === 'GET' && path === '/' ? this.deps.movedTo(visit) : '';
      if (movedTo) return send(res, 307, 'text/plain', '', { location: movedTo + carriedSearch((req.url ?? '').slice(path.length)) });
      if (req.method === 'GET' && await this.page(req, res, path)) return;
      throw new RefusedRequest(404, 'not_found');
    } catch (err: unknown) {
      const refused = err instanceof RefusedRequest ? err : null;
      if (!refused) this.logStranger(`[yobi-api] request failed: ${err instanceof Error ? err.message : String(err)}`);
      if (res.headersSent) { res.end(); return; }
      const status = refused?.status ?? 500;
      if (!req.complete) res.setHeader('connection', 'close');
      if (phoneKey) sendText(res, status, this.deps.say(PHONE_SAYS[refused?.code ?? ''] ?? 'api.say.badRequest'));
      else sendJson(res, status, { error: refused?.code ?? 'failed', ...(refused?.said ? { message: refused.said } : {}) } satisfies WebError, refused?.headers);
    }
  }

  private makeRoom(visit: WebVisit, path: string, key: string | undefined): void {
    const { req, res } = visit;
    const web = path.startsWith(WEB_API_PATH);
    const device = web ? this.deps.web.whose(visit) : null;
    const owner = device ?? (key ? this.deps.askKeyOf(key)?.id : undefined);
    const forPage = !path.startsWith('/api/');
    const leave = owner
      ? this.room.enter(`${path === `${WEB_API_PATH}media` ? 'media' : 'key'} ${owner}`, KEY_AT_ONCE)
      : forPage ? this.room.enter('page', PAGE_FILES_AT_ONCE) : this.room.enter('stranger', STRANGERS_AT_ONCE);
    if (!leave) throw new RefusedRequest(503, 'busy', { 'retry-after': '5' });
    res.once('close', leave);
    const body = setTimeout(() => { if (!req.complete) req.destroy(); }, device ? UPLOAD_MS : this.deps.bodyMs ?? BODY_MS);
    req.once('close', () => clearTimeout(body));
    if (!forPage) return;
    const sending = setTimeout(() => res.destroy(), PAGE_SEND_MS);
    res.once('close', () => clearTimeout(sending));
  }

  private admitted(req: http.IncomingMessage, entry: YobiApiKey | null): YobiApiKey {
    if (entry) return entry;
    this.logStranger(`[yobi-api] refused ${req.socket.remoteAddress ?? 'unknown address'}: no valid key`);
    throw new RefusedRequest(401, 'invalid_key');
  }

  private async admitWithText(req: http.IncomingMessage, key: string): Promise<{ entry: YobiApiKey; text: string }> {
    this.admitted(req, this.deps.askKeyOf(key));
    const text = textOf((await readJson(req)).text);
    return { entry: this.admitted(req, this.deps.askKeyOf(key)), text };
  }

  private async program(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST') throw new RefusedRequest(405, 'method_not_allowed');
    const key = bearerOf(req) ?? '';
    const { entry, text } = await this.admitWithText(req, key);
    if (!text) throw new RefusedRequest(400, 'no_text');
    const stop = new AbortController();
    res.once('close', () => stop.abort());
    const answer = await this.askOnce(entry, text, stop);
    if (res.destroyed) return;
    this.admitted(req, this.deps.askKeyOf(key));
    if (answer === null) sendJson(res, 502, { error: 'no_answer' });
    else sendJson(res, 200, { answer });
  }

  private takeTurn(entry: YobiApiKey): void {
    const wait = this.deps.rate.take(entry.id);
    if (wait) throw new RefusedRequest(429, 'rate_limited', { 'retry-after': String(wait) });
  }

  private async askOnce(entry: YobiApiKey, text: string, stop: AbortController): Promise<string | null> {
    if (this.programs.has(entry.id)) throw new RefusedRequest(429, 'busy');
    this.takeTurn(entry);
    this.deps.onUse(entry);
    this.programs.set(entry.id, stop);
    try {
      return await this.deps.ask(entry, text, 'program', stop.signal);
    } finally {
      this.programs.delete(entry.id);
    }
  }

  private async mcp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST') throw new RefusedRequest(405, 'method_not_allowed');
    const key = bearerOf(req) ?? '';
    const programNow = (): YobiApiKey | null => {
      const entry = this.deps.askKeyOf(key);
      return entry?.kind === 'program' ? entry : null;
    };
    this.admitted(req, programNow());
    const body = await readJson(req);
    await this.tools.handle(req, res, body, this.admitted(req, programNow()), programNow);
  }

  private async phone(req: http.IncomingMessage, res: http.ServerResponse, key: string): Promise<void> {
    if (req.method === 'GET') {
      this.admitted(req, this.deps.askKeyOf(key));
      return send(res, 303, 'text/plain', '', { location: '../../' });
    }
    if (req.method !== 'POST') throw new RefusedRequest(405, 'method_not_allowed');
    const { entry, text } = await this.admitWithText(req, key);
    const { jobs, rate, say } = this.deps;
    if (!jobs.owes(entry.id, text)) {
      if (!text) return sendText(res, 200, say('api.say.empty'));
      if (text.length > PHONE_TEXT_MAX) return sendText(res, 200, say('api.say.tooLong'));
      if (rate.take(entry.id)) return sendText(res, 200, say('api.say.tooMany'));
    }
    this.deps.onUse(entry);
    const startedAt = Date.now();
    res.once('close', () => {
      if (!res.writableFinished) this.deps.onLog(`[yobi-api] ${entry.name}: hung up after ${Math.round((Date.now() - startedAt) / 1_000)} s`);
    });
    const stopWaiting = keepAlive(res, 'text/plain', BEAT, this.deps.beatMs ?? PHONE_BEAT_MS);
    const { say: answer, heard } = await jobs.ask(
      entry.id, text, async (signal) => await this.deps.ask(entry, text, 'phone', signal) ?? say('api.say.failed'),
    );
    stopWaiting();
    if (res.destroyed) return;
    const reply = this.deps.askKeyOf(key) ? answer : say('api.say.invalidKey');
    res.once('finish', heard);
    if (res.headersSent) res.end(reply);
    else sendText(res, 200, reply);
  }

  private async admitRun(req: http.IncomingMessage, key: string): Promise<{ entry: YobiApiKey; flow: unknown; inputs: unknown }> {
    this.admitted(req, this.deps.askKeyOf(key));
    const body = await readJson(req);
    return { entry: this.admitted(req, this.deps.askKeyOf(key)), flow: body.flow, inputs: body.inputs };
  }

  private async programRun(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST') throw new RefusedRequest(405, 'method_not_allowed');
    const key = bearerOf(req) ?? '';
    const { entry, flow, inputs } = await this.admitRun(req, key);
    const ran = await this.runOnce(entry, flow, inputs);
    if (res.destroyed) return;
    const reply = givenTo(this.admitted(req, this.deps.askKeyOf(key)), ran);
    if (reply.ok) sendJson(res, 200, { answer: reply.answer });
    else sendJson(res, RUN_STATUS[reply.code], { error: reply.code, message: reply.detail } satisfies WebError);
  }

  private async runOnce(entry: YobiApiKey, flow: unknown, inputs: unknown): ReturnType<ApiFlowRun> {
    if (this.flowRuns.has(entry.id)) throw new RefusedRequest(429, 'busy');
    this.takeTurn(entry);
    return this.runFor(entry, flow, inputs);
  }

  private async runFor(entry: YobiApiKey, flow: unknown, inputs: unknown): ReturnType<ApiFlowRun> {
    this.deps.onUse(entry);
    const stop = new AbortController();
    this.flowRuns.set(entry.id, stop);
    try {
      const reply = await this.deps.runFlow(entry, { flow, inputs }, stop.signal);
      this.deps.onLog(`[yobi-api] ${entry.name}: flow ${reply.ok ? 'ran' : reply.code}`);
      return reply;
    } finally {
      this.flowRuns.delete(entry.id);
    }
  }

  private async phoneRun(req: http.IncomingMessage, res: http.ServerResponse, key: string): Promise<void> {
    if (req.method === 'GET') {
      this.admitted(req, this.deps.askKeyOf(key));
      return send(res, 303, 'text/plain', '', { location: '../../' });
    }
    if (req.method !== 'POST') throw new RefusedRequest(405, 'method_not_allowed');
    const { entry, flow, inputs } = await this.admitRun(req, key);
    const { rate, say } = this.deps;
    if (this.flowRuns.has(entry.id)) return sendText(res, 200, say('api.say.run.busy'));
    if (rate.take(entry.id)) return sendText(res, 200, say('api.say.tooMany'));
    const stopWaiting = keepAlive(res, 'text/plain', BEAT, this.deps.beatMs ?? PHONE_BEAT_MS);
    const ran = await this.runFor(entry, flow, inputs).finally(stopWaiting);
    if (res.destroyed) return;
    const now = this.deps.askKeyOf(key);
    const reply = now ? givenTo(now, ran) : ran;
    const said = reply.ok
      ? spokenText(reply.answer) || fillTemplate(say('api.say.run.done'), { name: reply.flowName })
      : say(`api.say.run.${reply.code}`);
    const text = now ? said : say('api.say.invalidKey');
    if (res.headersSent) res.end(text);
    else sendText(res, 200, text);
  }

  private async page(req: http.IncomingMessage, res: http.ServerResponse, path: string): Promise<boolean> {
    const file = await this.files(path);
    if (!file) return false;
    const zipped = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) ? file.zipped : undefined;
    send(res, 200, file.type, zipped ?? file.body, {
      ...file.headers,
      vary: 'accept-encoding',
      ...(zipped ? { 'content-encoding': 'gzip' } : {}),
    });
    return true;
  }
}
