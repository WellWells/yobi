import { ipcMain } from 'electron';
import { matchLineAccounts } from '../../shared/lineAccountMatch';
import { botEnabledFor, LINE_SCOPE_ALL, normalizeLineAccounts, pcInUse, type LineAccountsConfig } from '../../shared/lineAccountsConfig';
import { IPC } from '../../shared/types';
import type { LineAccountsResult, LineAccountView } from '../../shared/types';
import { config, saveConfig } from '../config';
import { sendLog, sendToRenderer } from '../helpers';
import { getLangCache, localizeUserFacingError, t } from '../i18n';
import { followFailing } from '../line/lineHealth';
import { lineAccountsRenamed, lineReaderSwitched } from '../line/readerSwitch';
import { isLineError } from '../line/errors';
import type { LineAccountInfo } from '../line/lineAccountResolve';
import { shownAccountName } from '../line/lineAccountShownName';
import {
  LOGOUT_NOTE_HISTORY_NOT_DELETED,
  LOGOUT_NOTE_SIGNED_IN_AGAIN,
  LOGOUT_NOTE_THIS_COMPUTER_ONLY,
  type NativeAccountsReply,
  type NativeAccountsRequest,
  type NativeFollowState,
  type NativeLoginReply,
  type NativeLoginRequest,
  type NativeSyncReply,
  type NativeSyncRequest,
} from '../line/nativeAccountsContract';
import { LineSignIns, maskEmail, withoutIdentities, type SignInOutcome } from './lineSignIn';

export interface LineAccountsHost {
  list(): Promise<LineAccountInfo[]>;
  pcOff(): Promise<boolean>;
  scope(): Promise<string>;
  setScope(arg: string): Promise<string>;
  follows(): Promise<NativeFollowState[]>;
  sync(req: NativeSyncRequest): Promise<NativeSyncReply>;
  reset(): void;
}

export interface LineAccountsIpcDeps {
  accounts(): LineAccountsHost | Promise<LineAccountsHost>;
  login(req: NativeLoginRequest): Promise<NativeLoginReply>;
  manage(req: NativeAccountsRequest): Promise<NativeAccountsReply>;
  refresh(): Promise<void>;
  botSwitched?(): void;
  renamed?(): void;
  pcSwitched?(on: boolean): void;
  signedIn?(account: string): Promise<void>;
  settling?(account: string): Promise<void>;
  settleFailed?(account: string): Promise<void>;
  log(line: string): void;
  sleep?(ms: number): Promise<void>;
  lineUnavailable?(): Promise<boolean>;
  forgetAccountData?(account: string): Promise<void>;
}

async function followManager(): Promise<import('../line/lineFollowManager').LineFollowManager> {
  return (await import('../line/lineFollows')).lineFollowManager();
}

const LIVE: LineAccountsIpcDeps = {
  accounts: async () => (await import('../line/sharedService')).getSharedLineAccounts(),
  login: async (req) => (await import('../line/nativeAccountCalls')).nativeLogin(req),
  manage: async (req) => (await import('../line/nativeAccountCalls')).nativeAccounts(req),
  refresh: async () => (await import('../line/lineFollows')).refreshLineFollows(),
  botSwitched: lineReaderSwitched,
  renamed: lineAccountsRenamed,
  pcSwitched: (on) => {
    void import('../line/sharedService').then(({ getSharedLineService }) => getSharedLineService().reset());
    sendToRenderer(IPC.LINE_PC_IN_USE_CHANGED, on);
  },
  signedIn: async (account) => (await followManager()).signedIn(account),
  settling: async (account) => (await followManager()).beginSettling(account),
  settleFailed: async (account) => (await followManager()).settleFailed(account),
  log: (line) => sendLog(line),
  lineUnavailable: async () => (await import('../line/linePlatform')).lineUnavailableHere(),
  forgetAccountData: async (account) => (await import('../line/lineDataDir')).forgetLineAccountData(account),
};

function localized(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return localizeUserFacingError(raw, getLangCache());
}

export { maskEmail, withoutIdentities };

function syncFailure(err: unknown): string {
  const strings = getLangCache();
  if (isLineError(err) && (err.code === 'TOKEN_NOT_FOUND' || err.code === 'LOGIN_ENDED')) return t(strings, 'settings.lineAccounts.ended');
  if (isLineError(err) && err.code === 'LOGIN_TOO_SOON') return t(strings, 'main.error.lineLoginTooSoon');
  return withoutIdentities(localized(err));
}

export function logoutNotice(notes: readonly string[] | undefined): string {
  const said = (notes ?? []).join('\n');
  if (!said) return '';
  const strings = getLangCache();
  const again = said.includes(LOGOUT_NOTE_SIGNED_IN_AGAIN);
  const kept = said.includes(LOGOUT_NOTE_HISTORY_NOT_DELETED);
  const lines: string[] = [];
  if (said.includes(LOGOUT_NOTE_THIS_COMPUTER_ONLY) || (!again && !kept)) lines.push(t(strings, 'settings.lineAccounts.logout.thisComputerOnly'));
  if (again) lines.push(t(strings, 'settings.lineAccounts.logout.signedInAgain'));
  if (kept) lines.push(t(strings, 'settings.lineAccounts.logout.historyNotDeleted'));
  return lines.join('\n');
}

function accountView(a: LineAccountInfo, follows: readonly NativeFollowState[], copying: boolean): LineAccountView {
  const follow = follows.find((f) => f.account === a.id);
  const ended = a.ended === true || follow?.ended === true;
  return {
    id: a.id, kind: a.kind, handle: a.handle, label: a.label, name: a.name, email: maskEmail(a.email),
    signedOut: a.signedOut, conflict: a.conflict, bot: botEnabledFor(normalizeLineAccounts(config.lineAccounts), a.id),
    ...(a.autoRelogin === undefined ? {} : { autoRelogin: a.autoRelogin }),
    ...(ended && !a.signedOut && a.autoRelogin === true && a.reloginAt ? { reloginAt: a.reloginAt } : {}),
    ...(a.kind === 'native' ? {
      sync: {
        running: follow?.running === true,
        ...(follow?.lastOkAt ? { lastOkAt: follow.lastOkAt } : {}),
        ...(copying ? { copying: true } : ended ? { ended: true } : followFailing(follow, Date.now()) ? { failing: true } : {}),
      },
    } : {}),
  };
}

function lines(...parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join('\n');
}

async function view(deps: LineAccountsIpcDeps, signIns: LineSignIns, own: SignInOutcome = {}): Promise<LineAccountsResult> {
  const host = await deps.accounts();
  const [list, scope, follows, pcOff, unavailable] = await Promise.all([
    host.list(), host.scope(), host.follows().catch(() => []), host.pcOff(), deps.lineUnavailable?.() ?? false,
  ]);
  const later = signIns.currentOutcome();
  const message = lines(own.message, later.message);
  const notice = lines(own.notice, later.notice);
  return {
    ok: true,
    scope,
    accounts: list.map((a) => accountView(a, follows, signIns.copying(a.id))),
    ...(message ? { message } : {}),
    ...(notice ? { notice } : {}),
    ...(pcOff ? { pcOff: true } : {}),
    ...(unavailable ? { unavailable: true } : {}),
  };
}

export function followRestoredLineSettings(): void {
  const on = pcInUse(normalizeLineAccounts(config.lineAccounts));
  if (on) sendToRenderer(IPC.LINE_PC_IN_USE_CHANGED, on);
  else LIVE.pcSwitched?.(on);
  lineReaderSwitched();
}

async function refreshedThen(refreshed: Promise<void>, tell: (() => void) | undefined): Promise<void> {
  try {
    await refreshed;
  } finally {
    tell?.();
  }
}

async function changed(deps: LineAccountsIpcDeps): Promise<void> {
  (await deps.accounts()).reset();
  await deps.refresh();
}

async function guarded(run: () => Promise<LineAccountsResult>): Promise<LineAccountsResult> {
  try {
    return await run();
  } catch (err) {
    return { ok: false, message: withoutIdentities(localized(err)) };
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function registerLineAccountsHandlers(deps: LineAccountsIpcDeps = LIVE): void {
  const signIns = new LineSignIns({
    login: (req: NativeLoginRequest): Promise<NativeLoginReply> => deps.login(req),
    settling: (account) => deps.settling?.(account) ?? Promise.resolve(),
    signedIn: (account) => deps.signedIn?.(account) ?? Promise.resolve(),
    settleFailed: (account) => deps.settleFailed?.(account) ?? Promise.resolve(),
    changed: () => changed(deps),
    botSwitched: () => deps.botSwitched?.(),
    log: (line) => deps.log(line),
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });
  const show = (own?: SignInOutcome): Promise<LineAccountsResult> => view(deps, signIns, own);
  const acting = (run: () => Promise<LineAccountsResult>): Promise<LineAccountsResult> => guarded(() => {
    signIns.clearOutcome();
    return run();
  });

  ipcMain.handle(IPC.LINE_ACCOUNTS_LIST, (_event, written: unknown) => guarded(async () => {
    const shown = await show();
    if (!shown.ok || !text(written)) return shown;
    const named = matchLineAccounts(text(written), await (await deps.accounts()).list());
    return { ...shown, named: named.map((account) => account.id) };
  }));

  ipcMain.handle(IPC.LINE_PC_IN_USE, () => pcInUse(normalizeLineAccounts(config.lineAccounts)));

  ipcMain.handle(IPC.LINE_ACCOUNTS_LABEL, (_event, id: unknown, label: unknown) => acting(async () => {
    await deps.manage({ op: 'label', account: text(id), label: text(label).trim() });
    await refreshedThen(changed(deps), deps.renamed);
    return show();
  }));

  ipcMain.handle(IPC.LINE_ACCOUNTS_LOGOUT, (_event, id: unknown, history: unknown) => acting(async () => {
    if (history !== 'keep' && history !== 'delete') throw new Error('history must be keep or delete');
    const account = text(id);
    const reply = await deps.manage({ op: 'logout', account, history });
    await refreshedThen(changed(deps), deps.botSwitched);
    const result = await show({ notice: logoutNotice(reply.notes) });
    if (history === 'delete' && result.ok && !result.accounts.some((a) => a.id === account)) {
      await deps.forgetAccountData?.(account).catch((err: unknown) => {
        deps.log(`[line] could not delete Yobi's records of an account whose history was deleted: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    return result;
  }));

  ipcMain.handle(IPC.LINE_ACCOUNTS_RELOGIN, (_event, id: unknown, on: unknown) => acting(async () => {
    if (typeof on !== 'boolean') throw new Error('on must be true or false');
    await deps.manage({ op: 'relogin', account: text(id), enabled: on });
    deps.log(`[line] auto sign-in again ${on ? 'on' : 'off'}`);
    return show();
  }));

  ipcMain.handle(IPC.LINE_ACCOUNTS_PC, (_event, on: unknown) => acting(async () => {
    if (typeof on !== 'boolean') throw new Error('on must be true or false');
    const current = normalizeLineAccounts(config.lineAccounts);
    const next: LineAccountsConfig = {
      scope: !on && current.scope === 'pc' ? LINE_SCOPE_ALL : current.scope,
      bot: current.bot,
      ...(on ? {} : { usePc: false as const }),
    };
    config.lineAccounts = next;
    saveConfig({ lineAccounts: next });
    deps.log(`[line] LINE for PC ${on ? 'on' : 'off'}`);
    deps.pcSwitched?.(on);
    await refreshedThen(deps.refresh(), deps.botSwitched);
    return show();
  }));

  ipcMain.handle(IPC.LINE_ACCOUNTS_SCOPE, (_event, scope: unknown) => acting(async () => {
    await (await deps.accounts()).setScope(text(scope));
    return show();
  }));

  ipcMain.handle(IPC.LINE_ACCOUNTS_BOT, (_event, id: unknown, on: unknown) => acting(async () => {
    const current = normalizeLineAccounts(config.lineAccounts);
    const next = { ...current, bot: { ...current.bot, [text(id)]: on === true } };
    config.lineAccounts = next;
    saveConfig({ lineAccounts: next });
    await refreshedThen(deps.refresh(), deps.botSwitched);
    return show();
  }));

  ipcMain.handle(IPC.LINE_ACCOUNTS_SYNC, (_event, id: unknown) => acting(async () => {
    const host = await deps.accounts();
    const only = text(id);
    const failed: string[] = [];
    for (const a of (await host.list()).filter((x) => x.kind === 'native' && !x.signedOut && (!only || x.id === only))) {
      try {
        await host.sync({ account: a.id });
      } catch (err) {
        failed.push(`${shownAccountName(a)}: ${syncFailure(err)}`);
      }
    }
    return show({ message: failed.join('\n') });
  }));

  ipcMain.handle(IPC.LINE_LOGIN_START, (_event, raw: unknown) => {
    const start = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    if (start.method === 'qr') return signIns.start('qr', { op: 'start', method: 'qr' });
    if (start.method !== 'password') return { ok: false, message: localized('unknown sign-in method') };
    return signIns.start('password', { op: 'start', method: 'password', email: text(start.email).trim(), password: text(start.password) });
  });

  ipcMain.handle(IPC.LINE_LOGIN_POLL, (_event, session: unknown) => signIns.poll(text(session)));

  ipcMain.handle(IPC.LINE_LOGIN_CANCEL, async (_event, session: unknown) => {
    await signIns.cancel(text(session));
    return { ok: true };
  });
}
