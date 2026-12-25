import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import type { YobiApiActionResult, YobiApiKeyResult, YobiApiSnapshot, YobiConnectRequest, YobiConnectResult, YobiJoinAs, YobiJoinResult, YobiLoginResult } from '../../shared/yobiApi';
import { config, saveConfig } from '../config';
import { sendLog } from '../helpers';
import { normalizeApiHost, normalizeApiPort } from '../yobiApi/apiConfig';
import type { IpcContext } from './context';

function connectRequest(value: unknown): YobiConnectRequest {
  const { lan, person } = (value && typeof value === 'object' ? value : {}) as { lan?: { address?: unknown } | null; person?: unknown };
  return {
    ...(person === undefined ? {} : { person: String(person) }),
    ...(typeof lan?.address === 'string' ? { lan: { address: lan.address } } : {}),
  };
}

export function registerYobiApiHandlers(ctx: IpcContext): void {
  const { yobiApiRuntime: runtime } = ctx;

  async function apply(patch: Partial<typeof config.yobiApi>): Promise<YobiApiActionResult> {
    config.yobiApi = { ...config.yobiApi, ...patch };
    saveConfig({ yobiApi: config.yobiApi });
    await runtime.syncWithConfig();
    const snapshot = runtime.snapshot();
    return { ok: snapshot.status !== 'error', ...(snapshot.error ? { message: snapshot.error } : {}), snapshot };
  }

  ipcMain.handle(IPC.YOBI_API_GET_SETTINGS, (): YobiApiSnapshot => {
    runtime.recheck();
    return runtime.snapshot();
  });

  ipcMain.handle(IPC.YOBI_API_UPDATE_ENABLED, (_event, enabled: unknown) => {
    sendLog(`[yobi-api] switched ${enabled === true ? 'on' : 'off'}`);
    return apply({ enabled: enabled === true });
  });

  ipcMain.handle(IPC.YOBI_API_UPDATE_SERVER, (_event, raw: unknown) => {
    const patch = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    return apply({
      ...('host' in patch ? { host: normalizeApiHost(patch.host) } : {}),
      ...('port' in patch ? { port: normalizeApiPort(patch.port) } : {}),
      ...('joinRequests' in patch ? { joinRequests: patch.joinRequests === true } : {}),
    });
  });

  ipcMain.handle(IPC.YOBI_API_UPDATE_MODEL, (_event, targetUrl: unknown) =>
    apply({ targetUrl: typeof targetUrl === 'string' ? targetUrl.trim() : '' }));

  ipcMain.handle(IPC.YOBI_API_CREATE_KEY, (_event, name: unknown): YobiApiKeyResult => {
    const issued = runtime.createKey(name);
    return { issued, snapshot: runtime.snapshot() };
  });

  ipcMain.handle(IPC.YOBI_API_RENAME_KEY, (_event, id: unknown, name: unknown): YobiApiSnapshot => {
    if (typeof id === 'string') runtime.renameKey(id, name);
    return runtime.snapshot();
  });

  ipcMain.handle(IPC.YOBI_API_SET_KEY_FLOWS, (_event, id: unknown, flowId: unknown, granted: unknown): YobiApiSnapshot => {
    if (typeof id === 'string') runtime.grantFlow(id, flowId, granted === true);
    return runtime.snapshot();
  });

  ipcMain.handle(IPC.YOBI_API_REMOVE_KEY, (_event, id: unknown): YobiApiSnapshot => {
    if (typeof id === 'string') runtime.removeKey(id);
    return runtime.snapshot();
  });

  ipcMain.handle(IPC.YOBI_API_CONNECT_PHONE, (_event, request: unknown): Promise<YobiConnectResult> =>
    runtime.connectPhone(connectRequest(request)));

  ipcMain.handle(IPC.YOBI_API_END_PAIRING, (_event, id: unknown): YobiApiSnapshot => {
    runtime.endPairing(typeof id === 'string' ? id : undefined);
    return runtime.snapshot();
  });

  ipcMain.handle(IPC.YOBI_API_ALLOW_JOIN, (_event, id: unknown, as: unknown): YobiJoinResult => {
    const { person, add, me } = (as && typeof as === 'object' ? as : {}) as { person?: unknown; add?: unknown; me?: unknown };
    const own = me === true && person === undefined && add === undefined;
    const chosen: YobiJoinAs | null = own ? { me } : typeof person === 'string' ? { person } : add && typeof add === 'object' ? { add } : null;
    const ok = typeof id === 'string' && chosen !== null && runtime.allowJoin(id, chosen);
    return { ok, snapshot: runtime.snapshot() };
  });

  ipcMain.handle(IPC.YOBI_API_SET_LOGIN, async (_event, raw: unknown, person: unknown): Promise<YobiLoginResult> => {
    const { name, password } = (raw && typeof raw === 'object' ? raw : {}) as { name?: unknown; password?: unknown };
    const login = raw === null ? null : { name: typeof name === 'string' ? name : '', password: typeof password === 'string' ? password : '' };
    const problem = await runtime.setLogin(login, person === undefined ? undefined : String(person));
    return { ...(problem ? { problem } : {}), snapshot: runtime.snapshot() };
  });

  ipcMain.handle(IPC.YOBI_API_DROP_JOIN, (_event, id: unknown): YobiApiSnapshot => {
    if (id === undefined || typeof id === 'string') runtime.dropJoin(id);
    return runtime.snapshot();
  });
}
