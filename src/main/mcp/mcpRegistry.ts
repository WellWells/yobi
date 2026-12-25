import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import type { FetchLike, Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { config, saveConfig } from '../config';
import type { Config } from '../configTypes';
import { assertPublicHttpUrl, guardedFetch } from '../net/ssrfGuard';
import { errorText } from '../../shared/errorText';
import { slugifyCommandName } from '../../shared/mcpCommand';
import { connectsOnUse } from '../../shared/mcpConnectOnUse';
import { BUILTIN_CONNECTORS, BUILTIN_LYRICS_SERVER_ID, findBuiltinConnector } from '../../shared/builtinConnectors';
import type { ConnectorRef } from '../../shared/builtinConnectors';
import type { McpConnectionStatus, McpServerActionResult, McpServerConfig, McpServerSaveRequest, McpServerView, McpToolInfo } from '../../shared/types';
import { withCallStop } from './callStop';
import { CONNECTOR_WITHDRAWN, isConnectorWithdrawn } from './connectorGate';
import { ANSWER_LOST_META_KEY, DISPLAY_TEXT_META_KEY, DOCUMENTS_META_KEY, PICTURES_META_KEY, VIDEO_LIST_META_KEY, WIDGETS_META_KEY } from './mcpTypes';
import { readWidget } from '../../shared/widgets/turnWidgets';
import type { McpCallAccess, McpTool, McpToolResult } from './mcpTypes';
import { McpAuthProvider } from './mcpAuthProvider';
import { startCallbackServer } from './mcpCallbackServer';
import {
  MCP_INVALID_URL_PREFIX,
  MCP_SERVER_NOT_FOUND,
  MCP_UNKNOWN_BUILTIN,
  MCP_UNKNOWN_SERVER,
  MCP_URL_NEEDS_HTTPS,
} from './mcpErrors';
import type { McpAuthPageText } from './mcpErrors';
import { clearAuthRecord, getAuthRecord, setAuthRecord } from './mcpTokenStore';
import { buildManualAuthHeaders } from './mcpAuthHeaders';
import { filterAgentServers } from '../flow/agent/mcpTools';
import { BUILTIN_RUNTIMES, type BuiltinConnection, type BuiltinRuntime } from './builtinRuntimes';

export type { BuiltinConnection, BuiltinRuntime } from './builtinRuntimes';

const CLIENT_NAME = 'Yobi';
const AUTH_TIMEOUT_MS = 5 * 60_000;
const CALL_TIMEOUT_MS = 120_000;
export const STOP_GRACE_MS = 5_000;
const BUILTIN_RETRY_MS = 10_000;

export interface McpRegistryDeps {
  clientVersion: string;
  broadcast: (servers: McpServerView[]) => void;
  openExternal: (url: string) => Promise<void>;
  log: (message: string) => void;
  authPageText?: McpAuthPageText;
  fetchImpl?: FetchLike;
  builtins?: Readonly<Record<string, BuiltinRuntime>>;
  builtinRetryMs?: number;
}

interface ServerRuntime {
  config: McpServerConfig;
  status: McpConnectionStatus;
  tools: McpTool[];
  client: Client | null;
  transport: Transport | null;
  error?: string;
  interactive: boolean;
  needsAuth: boolean;
  kind: 'http' | 'builtin';
  close?: () => Promise<void>;
  cuts: number;
}

export interface ConnectedServerTools {
  serverId: string;
  serverName: string;
  url: string;
  tools: McpTool[];
}

function isSessionLost(rt: ServerRuntime, transport: Transport | null, err: unknown): boolean {
  return rt.kind === 'http'
    && err instanceof StreamableHTTPError && err.code === 404
    && transport instanceof StreamableHTTPClientTransport && Boolean(transport.sessionId);
}

export class McpNotConnectedError extends Error {
  readonly notConnected = true;
}

function notConnectedError(serverId: string): Error {
  return new McpNotConnectedError(`MCP server "${serverId}" is not connected`);
}

export class McpCallNotSentError extends Error {
  readonly notSent = true;
}

async function withStopGrace(stop: AbortSignal, call: (signal: AbortSignal) => Promise<CallToolResult>): Promise<CallToolResult> {
  const giveUp = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stopped = (): void => { timer = setTimeout(() => giveUp.abort(stop.reason), STOP_GRACE_MS); };
  stop.addEventListener('abort', stopped, { once: true });
  try {
    return await withCallStop(stop, () => call(giveUp.signal));
  } finally {
    stop.removeEventListener('abort', stopped);
    clearTimeout(timer);
  }
}

function builtinFiles(result: CallToolResult, key: string): string[] {
  const files = result._meta?.[key];
  return Array.isArray(files) ? files.filter((file): file is string => typeof file === 'string' && file.length > 0) : [];
}

async function finished(builtin: BuiltinRuntime | undefined, name: string, result: CallToolResult): Promise<CallToolResult> {
  return builtin?.finishCall ? builtin.finishCall(name, result) : result;
}

export function flattenResult(result: CallToolResult, builtin = false, allowDisplayText = false): McpToolResult {
  const parts: string[] = [];
  for (const item of result.content ?? []) {
    if (item.type === 'text') parts.push(item.text);
    else if (item.type === 'image') parts.push('[image content omitted]');
    else if (item.type === 'audio') parts.push('[audio content omitted]');
    else if (item.type === 'resource') {
      const resource = item.resource;
      const embedded = 'text' in resource && typeof resource.text === 'string' ? resource.text : '';
      parts.push(embedded || `[resource ${resource.uri ?? ''}]`);
    }
  }
  let text = parts.join('\n').trim();
  if (!text && result.structuredContent !== undefined) text = JSON.stringify(result.structuredContent);
  const ok = builtin && result.isError !== true;
  const displayText = ok && allowDisplayText ? result._meta?.[DISPLAY_TEXT_META_KEY] : undefined;
  const pictures = ok ? builtinFiles(result, PICTURES_META_KEY) : [];
  const documents = ok ? builtinFiles(result, DOCUMENTS_META_KEY) : [];
  const videoList = ok ? result._meta?.[VIDEO_LIST_META_KEY] : undefined;
  const given = ok ? result._meta?.[WIDGETS_META_KEY] : undefined;
  const widgets = Array.isArray(given) ? given.map(readWidget).filter((widget) => widget !== null) : [];
  return {
    text,
    isError: result.isError === true,
    ...(builtin && result.isError === true && result._meta?.[ANSWER_LOST_META_KEY] === true ? { answerLost: true as const } : {}),
    ...(typeof displayText === 'string' && displayText ? { displayText } : {}),
    ...(pictures.length > 0 ? { pictures } : {}),
    ...(documents.length > 0 ? { documents } : {}),
    ...(typeof videoList === 'string' && videoList ? { videoList } : {}),
    ...(widgets.length > 0 ? { widgets } : {}),
  };
}

export function toolInfo(tool: McpTool): McpToolInfo {
  const title = (tool.title ?? tool.annotations?.title)?.trim();
  return title ? { name: tool.name, title } : { name: tool.name };
}

export class McpRegistry {
  private readonly runtimes = new Map<string, ServerRuntime>();
  private readonly watchers = new Map<string, ReturnType<typeof setInterval>>();
  private readonly failedAvailability = new Map<string, string | null>();
  private readonly renewing = new Map<string, Promise<void>>();
  private readonly attempts = new Map<string, Promise<McpServerView>>();

  constructor(private readonly deps: McpRegistryDeps) {
    for (const server of config.mcpServers) {
      this.runtimes.set(server.id, newRuntime(server));
    }
    for (const builtin of BUILTIN_CONNECTORS) {
      if (config[builtin.flag]) this.runtimes.set(builtin.id, newBuiltinRuntime(builtin.descriptor()));
    }
  }

  private fetchImpl(): FetchLike {
    return this.deps.fetchImpl ?? guardedFetch;
  }

  private builtinRuntime(id: string): BuiltinRuntime | undefined {
    return (this.deps.builtins ?? BUILTIN_RUNTIMES)[id];
  }

  private viewFor(rt: ServerRuntime): McpServerView {
    const record = getAuthRecord(rt.config.id);
    return {
      ...rt.config,
      status: rt.status,
      toolCount: rt.tools.length,
      authorized: Boolean(record?.tokens),
      hasToken: Boolean(record?.manualToken),
      error: rt.error,
      tools: rt.tools.map(toolInfo),
      ...(this.wouldConnectOnUse(rt, record) ? { connectOnUse: true } : {}),
    };
  }

  private wouldConnectOnUse(rt: ServerRuntime, record = getAuthRecord(rt.config.id)): boolean {
    return connectsOnUse({
      status: rt.status,
      enabled: rt.config.enabled !== false,
      builtin: rt.kind === 'builtin',
      url: rt.config.url,
      hasTokens: Boolean(record?.tokens),
      hasManualToken: Boolean(record?.manualToken),
      hasClient: Boolean(record?.client),
    });
  }

  listServers(): McpServerView[] {
    return [...this.runtimes.values()].map((rt) => this.viewFor(rt));
  }

  private broadcastAll(): void {
    this.deps.broadcast(this.listServers());
  }

  private setStatus(rt: ServerRuntime, status: McpConnectionStatus): void {
    rt.status = status;
    this.broadcastAll();
  }

  private async listAllTools(client: Client): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined);
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor);
    return tools;
  }

  private connect(id: string, interactive: boolean): Promise<McpServerView> {
    const pending = this.attempts.get(id);
    if (pending) return pending;
    const attempt = this.attemptConnect(id, interactive).finally(() => this.attempts.delete(id));
    this.attempts.set(id, attempt);
    return attempt;
  }

  private async attemptConnect(id: string, interactive: boolean): Promise<McpServerView> {
    const rt = this.runtimes.get(id);
    if (!rt) throw new Error(MCP_UNKNOWN_SERVER);
    if (rt.status === 'connecting') return this.viewFor(rt);
    if (rt.kind === 'builtin') return this.connectBuiltin(rt);
    try {
      await assertPublicHttpUrl(rt.config.url);
    } catch (err) {
      rt.error = `${MCP_INVALID_URL_PREFIX}${errorText(err)}`;
      this.setStatus(rt, 'error');
      return this.viewFor(rt);
    }

    this.setStatus(rt, 'connecting');

    const manualToken = getAuthRecord(rt.config.id)?.manualToken;
    if (manualToken) {
      const client = new Client({ name: CLIENT_NAME, version: this.deps.clientVersion });
      const transport = new StreamableHTTPClientTransport(new URL(rt.config.url), {
        requestInit: { headers: buildManualAuthHeaders(manualToken, rt.config.headerName) },
        fetch: this.fetchImpl(),
      });
      try {
        await client.connect(transport);
        const tools = await this.listAllTools(client);
        rt.client = client;
        rt.transport = transport;
        rt.tools = tools;
        rt.error = undefined;
        this.setStatus(rt, 'connected');
        this.deps.log(`[mcp] connected ${rt.config.name} (${tools.length} tools, token auth)`);
      } catch (err) {
        await client.close().catch(() => {});
        rt.client = null;
        rt.transport = null;
        rt.tools = [];
        rt.error = errorText(err);
        this.setStatus(rt, 'error');
        this.deps.log(`[mcp] connect failed ${rt.config.name}: ${rt.error}`);
      }
      return this.viewFor(rt);
    }

    rt.interactive = interactive;
    rt.needsAuth = false;

    const callback = await startCallbackServer(this.deps.authPageText);
    const provider = new McpAuthProvider(rt.config.id, callback.redirectUri, {
      isInteractive: () => rt.interactive,
      openBrowser: this.deps.openExternal,
      onNeedsAuth: () => { rt.needsAuth = true; },
    });
    const makeTransport = (): StreamableHTTPClientTransport =>
      new StreamableHTTPClientTransport(new URL(rt.config.url), { authProvider: provider, fetch: this.fetchImpl() });
    const makeClient = (): Client => new Client({ name: CLIENT_NAME, version: this.deps.clientVersion });

    let client = makeClient();
    let transport = makeTransport();
    try {
      try {
        await client.connect(transport);
      } catch (err) {
        if (err instanceof UnauthorizedError && rt.interactive) {
          const code = await callback.waitForCode(provider.expectedState, AUTH_TIMEOUT_MS);
          await transport.finishAuth(code);
          transport = makeTransport();
          client = makeClient();
          await client.connect(transport);
        } else {
          throw err;
        }
      }
      const tools = await this.listAllTools(client);
      rt.client = client;
      rt.transport = transport;
      rt.tools = tools;
      rt.error = undefined;
      this.setStatus(rt, 'connected');
      this.deps.log(`[mcp] connected ${rt.config.name} (${tools.length} tools)`);
    } catch (err) {
      await client.close().catch(() => {});
      rt.client = null;
      rt.transport = null;
      rt.tools = [];
      rt.error = errorText(err);
      this.setStatus(rt, rt.needsAuth ? 'needs_auth' : 'error');
      this.deps.log(`[mcp] connect failed ${rt.config.name}: ${rt.error}`);
    } finally {
      callback.close();
      rt.interactive = false;
    }
    return this.viewFor(rt);
  }

  private async connectBuiltin(rt: ServerRuntime): Promise<McpServerView> {
    const id = rt.config.id;
    const runtime = this.builtinRuntime(id);
    if (!runtime) {
      rt.error = MCP_UNKNOWN_BUILTIN;
      this.setStatus(rt, 'error');
      return this.viewFor(rt);
    }
    const availability = runtime.availability?.() ?? null;
    if (runtime.availability && availability === null) {
      rt.error = runtime.unavailableError;
      this.failedAvailability.set(id, null);
      this.setStatus(rt, 'error');
      this.watchBuiltin(id, runtime);
      return this.viewFor(rt);
    }

    this.setStatus(rt, 'connecting');
    let conn: BuiltinConnection | undefined;
    try {
      conn = await runtime.connect(CLIENT_NAME, this.deps.clientVersion);
      const tools = await this.listAllTools(conn.client);
      rt.client = conn.client;
      rt.transport = null;
      rt.close = conn.close;
      rt.tools = tools;
      rt.error = undefined;
      this.stopWatching(id);
      this.setStatus(rt, 'connected');
      this.deps.log(`[mcp] connected ${rt.config.name} (${tools.length} tools, in-process)`);
    } catch (err) {
      await conn?.close().catch(() => {});
      await rt.close?.().catch(() => {});
      rt.client = null;
      rt.close = undefined;
      rt.tools = [];
      rt.error = errorText(err);
      this.setStatus(rt, 'error');
      this.deps.log(`[mcp] connect failed ${rt.config.name}: ${rt.error}`);
      if (runtime.availability) {
        this.failedAvailability.set(id, availability);
        this.watchBuiltin(id, runtime);
      }
    }
    return this.viewFor(rt);
  }

  private watchBuiltin(id: string, runtime: BuiltinRuntime): void {
    if (!runtime.availability || this.watchers.has(id)) return;
    const timer = setInterval(() => {
      const rt = this.runtimes.get(id);
      if (!rt || rt.status === 'connected') {
        this.stopWatching(id);
        return;
      }
      if (rt.status === 'connecting') return;
      const availability = runtime.availability?.() ?? null;
      if (availability === this.failedAvailability.get(id)) return;
      void this.connect(id, false);
    }, this.deps.builtinRetryMs ?? BUILTIN_RETRY_MS);
    timer.unref?.();
    this.watchers.set(id, timer);
  }

  private stopWatching(id: string): void {
    const timer = this.watchers.get(id);
    if (timer) clearInterval(timer);
    this.watchers.delete(id);
    this.failedAvailability.delete(id);
  }

  async connectServer(id: string): Promise<McpServerActionResult> {
    const view = await this.connect(id, true);
    return { ok: view.status === 'connected', servers: this.listServers(), error: view.error };
  }

  connectForUse(ids: readonly string[] | undefined, named: boolean): { servers: ConnectorRef[]; settled: Promise<void> } {
    const wanted = ids ? new Set(ids) : null;
    const targets = [...this.runtimes.values()].filter((rt) => {
      if (wanted && !wanted.has(rt.config.id)) return false;
      if (!named && (rt.status === 'error' || (rt.cuts > 0 && rt.status === 'disconnected'))) return false;
      if (rt.interactive) return false;
      return (rt.kind === 'builtin' || rt.config.agentEnabled !== false) && this.wouldConnectOnUse(rt);
    });
    const settled = Promise.all(targets.map(async (rt) => {
      if (rt.status !== 'connecting') this.deps.log(`[mcp] connecting ${rt.config.name} on use`);
      try {
        await this.connect(rt.config.id, false);
      } catch (err) {
        this.deps.log(`[mcp] connect on use failed ${rt.config.name}: ${errorText(err)}`);
      }
    })).then(() => undefined);
    return { servers: targets.map((rt) => ({ id: rt.config.id, name: rt.config.name })), settled };
  }

  async setBuiltinEnabled(id: string, enabled: boolean): Promise<McpServerActionResult> {
    const builtin = findBuiltinConnector(id);
    if (!builtin) return { ok: false, servers: this.listServers(), error: MCP_UNKNOWN_BUILTIN };
    config[builtin.flag] = enabled;
    const patch: Partial<Config> = {};
    patch[builtin.flag] = enabled;
    saveConfig(patch);

    const existing = this.runtimes.get(id);
    if (enabled) {
      if (existing?.status === 'connected') return { ok: true, servers: this.listServers() };
      if (!existing) this.runtimes.set(id, newBuiltinRuntime(builtin.descriptor()));
      const view = await this.connect(id, false);
      return { ok: view.status === 'connected', servers: this.listServers(), error: view.error };
    }
    this.stopWatching(id);
    if (existing) {
      await existing.close?.().catch(() => {});
      void existing.client?.close();
      this.runtimes.delete(id);
    }
    this.builtinRuntime(id)?.onDisabled?.();
    this.broadcastAll();
    return { ok: true, servers: this.listServers() };
  }

  disconnectServer(id: string): McpServerActionResult {
    const rt = this.runtimes.get(id);
    if (rt) {
      rt.cuts += 1;
      this.stopWatching(id);
      void rt.close?.();
      void rt.client?.close();
      rt.client = null;
      rt.transport = null;
      rt.close = undefined;
      rt.tools = [];
      rt.error = undefined;
      this.setStatus(rt, 'disconnected');
    }
    return { ok: true, servers: this.listServers() };
  }

  async saveServer(req: McpServerSaveRequest): Promise<McpServerActionResult> {
    const url = (req.url ?? '').trim();
    try {
      const parsed = await assertPublicHttpUrl(url);
      if (parsed.protocol !== 'https:') throw new Error(MCP_URL_NEEDS_HTTPS);
    } catch (err) {
      return { ok: false, servers: this.listServers(), error: `${MCP_INVALID_URL_PREFIX}${errorText(err)}` };
    }
    const name = (req.name ?? '').trim() || hostnameOf(url);
    const headerName = (req.headerName ?? '').trim() || undefined;
    const commandName = slugifyCommandName(req.commandName ?? '') || undefined;
    const id = (req.id ?? '').trim();
    const existing = id ? config.mcpServers.find((s) => s.id === id) : undefined;
    if (id && !existing) return { ok: false, servers: this.listServers(), error: MCP_SERVER_NOT_FOUND };

    let targetId: string;
    if (existing) {
      const urlChanged = existing.url !== url;
      existing.name = name;
      existing.url = url;
      existing.headerName = headerName;
      if (req.commandName !== undefined) existing.commandName = commandName;
      if (req.agentEnabled !== undefined) existing.agentEnabled = req.agentEnabled;
      if (req.autoApproveWrites !== undefined) existing.autoApproveWrites = req.autoApproveWrites;
      const rt = this.runtimes.get(existing.id);
      if (rt) rt.config = existing;
      if (urlChanged && rt) {
        rt.cuts += 1;
        void rt.client?.close();
        rt.client = null;
        rt.transport = null;
        rt.tools = [];
        rt.status = 'disconnected';
        clearAuthRecord(existing.id);
      }
      targetId = existing.id;
    } else {
      const server: McpServerConfig = {
        id: randomUUID(),
        name,
        url,
        enabled: true,
        agentEnabled: req.agentEnabled !== false,
        autoApproveWrites: req.autoApproveWrites === true,
        createdAt: new Date().toISOString(),
        headerName,
        ...(commandName ? { commandName } : {}),
      };
      config.mcpServers.push(server);
      this.runtimes.set(server.id, newRuntime(server));
      targetId = server.id;
    }
    const token = (req.token ?? '').trim();
    if (token) await setAuthRecord(targetId, { ...(getAuthRecord(targetId) ?? {}), manualToken: token });

    saveConfig({ mcpServers: config.mcpServers });
    this.broadcastAll();
    return { ok: true, servers: this.listServers() };
  }

  syncWithConfig(): void {
    const wanted = new Set(config.mcpServers.map((server) => server.id));
    for (const [id, rt] of [...this.runtimes]) {
      if (rt.kind === 'builtin') continue;
      if (wanted.has(id)) continue;
      void rt.client?.close();
      this.runtimes.delete(id);
    }
    for (const server of config.mcpServers) {
      const existing = this.runtimes.get(server.id);
      if (existing && existing.config.url === server.url) {
        existing.config = server;
        continue;
      }
      if (existing) {
        void existing.client?.close();
        clearAuthRecord(server.id);
      }
      this.runtimes.set(server.id, newRuntime(server));
    }
    this.broadcastAll();
  }

  removeServer(id: string): McpServerActionResult {
    const index = config.mcpServers.findIndex((s) => s.id === id);
    if (index === -1) return { ok: false, servers: this.listServers(), error: MCP_SERVER_NOT_FOUND };
    const rt = this.runtimes.get(id);
    void rt?.client?.close();
    this.runtimes.delete(id);
    clearAuthRecord(id);
    config.mcpServers.splice(index, 1);
    saveConfig({ mcpServers: config.mcpServers });
    this.broadcastAll();
    return { ok: true, servers: this.listServers() };
  }

  getConnectedTools(): ConnectedServerTools[] {
    const out: ConnectedServerTools[] = [];
    for (const rt of this.runtimes.values()) {
      if (rt.status === 'connected' && rt.tools.length > 0) {
        out.push({ serverId: rt.config.id, serverName: rt.config.name, url: rt.config.url, tools: rt.tools });
      }
    }
    return out;
  }

  getAgentTools(): ConnectedServerTools[] {
    const connected = this.getConnectedTools();
    const httpTools = filterAgentServers(connected, config.mcpServers);
    const builtinTools = connected.filter((entry) => findBuiltinConnector(entry.serverId));
    return [...httpTools, ...builtinTools];
  }

  setAutoApproveWrites(serverId: string, value: boolean): boolean {
    const server = config.mcpServers.find((s) => s.id === serverId);
    if (!server) return false;
    server.autoApproveWrites = value;
    const rt = this.runtimes.get(serverId);
    if (rt) rt.config = server;
    saveConfig({ mcpServers: config.mcpServers });
    this.broadcastAll();
    return true;
  }

  private renewSession(id: string, failed: Client): Promise<void> {
    const pending = this.renewing.get(id);
    if (pending) return pending;
    const task = (async () => {
      const rt = this.runtimes.get(id);
      if (!rt || rt.client !== failed) return;
      const cuts = rt.cuts;
      this.deps.log(`[mcp] ${rt.config.name} dropped its session; reconnecting`);
      try {
        await this.connect(id, false);
      } catch (err) {
        this.deps.log(`[mcp] session renewal failed ${rt.config.name}: ${errorText(err)}`);
      } finally {
        void failed.close().catch(() => {});
      }
      this.standDownIfOverruled(id, rt, cuts);
    })().finally(() => this.renewing.delete(id));
    this.renewing.set(id, task);
    return task;
  }

  private standDownIfOverruled(id: string, rt: ServerRuntime, cuts: number): void {
    if (this.runtimes.get(id) !== rt) {
      void rt.client?.close().catch(() => {});
      rt.client = null;
      rt.transport = null;
      rt.tools = [];
      return;
    }
    if (rt.cuts === cuts) return;
    this.deps.log(`[mcp] ${rt.config.name} was disconnected while its session was renewed; leaving it disconnected`);
    this.disconnectServer(id);
  }

  async callTool(
    serverId: string,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    replayable = false,
    access: McpCallAccess = {},
  ): Promise<McpToolResult> {
    await this.renewing.get(serverId);
    const rt = this.runtimes.get(serverId);
    if (!rt?.client || rt.status !== 'connected') throw notConnectedError(serverId);
    const client = rt.client;
    const transport = rt.transport;
    const builtin = rt.kind === 'builtin' ? this.builtinRuntime(serverId) : undefined;
    const verdict = builtin?.prepareCall ? await builtin.prepareCall(name, args, access) : { args };
    if ('denied' in verdict) return { text: verdict.denied, isError: true };
    if (isConnectorWithdrawn(serverId)) return { text: CONNECTOR_WITHDRAWN, isError: true };
    const timeout = builtin?.callTimeoutMs ?? CALL_TIMEOUT_MS;
    const lyrics = serverId === BUILTIN_LYRICS_SERVER_ID && name === 'lyrics_find';
    const call = async (given?: AbortSignal): Promise<CallToolResult> =>
      await client.callTool({ name, arguments: verdict.args }, undefined, { signal: given, timeout }) as CallToolResult;
    if (!replayable && signal?.aborted) throw new McpCallNotSentError('The run was stopped; this call was not sent.');
    try {
      const result = builtin && !replayable && signal ? await withStopGrace(signal, call) : await call(signal);
      return flattenResult(await finished(builtin, name, result), rt.kind === 'builtin', lyrics);
    } catch (err) {
      if (signal?.aborted || !isSessionLost(rt, transport, err)) throw err;
    }

    await this.renewSession(serverId, client);
    const fresh = this.runtimes.get(serverId);
    if (!fresh?.client || fresh.status !== 'connected') throw notConnectedError(serverId);
    if (isConnectorWithdrawn(serverId)) return { text: CONNECTOR_WITHDRAWN, isError: true };
    if (!replayable) {
      throw new McpCallNotSentError(`MCP server "${serverId}" had dropped its session and has been reconnected; this call was not sent. Send it again if it is still wanted.`);
    }
    const result = await fresh.client.callTool({ name, arguments: verdict.args }, undefined, { signal, timeout });
    return flattenResult(await finished(builtin, name, result as CallToolResult), fresh.kind === 'builtin', lyrics);
  }

  async syncOnBoot(): Promise<void> {
    const reconnectable = [...this.runtimes.values()].filter((rt) => {
      if (!rt.config.enabled) return false;
      if (rt.kind === 'builtin') return true;
      const record = getAuthRecord(rt.config.id);
      return Boolean(record?.tokens || record?.manualToken);
    });
    await Promise.all(reconnectable.map((rt) => this.connect(rt.config.id, false)));
  }
}

function newRuntime(server: McpServerConfig): ServerRuntime {
  return { config: server, status: 'disconnected', tools: [], client: null, transport: null, interactive: false, needsAuth: false, kind: 'http', cuts: 0 };
}

function newBuiltinRuntime(server: McpServerConfig): ServerRuntime {
  return { config: server, status: 'disconnected', tools: [], client: null, transport: null, interactive: false, needsAuth: false, kind: 'builtin', cuts: 0 };
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

let registry: McpRegistry | null = null;

export function initMcpRegistry(deps: McpRegistryDeps): McpRegistry {
  registry = new McpRegistry(deps);
  return registry;
}

export function getMcpRegistry(): McpRegistry | null {
  return registry;
}
