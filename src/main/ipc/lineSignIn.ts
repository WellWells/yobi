import { getLangCache, localizeUserFacingError, t } from '../i18n';
import { isLineError } from '../line/errors';
import {
  LOGIN_NOTE_PREVIOUS_IN_USE,
  LOGIN_NOTE_STOPPED_BEFORE_SYNC,
  LOGIN_NOTE_SYNC_UNFINISHED,
  type NativeLoginReply,
  type NativeLoginRequest,
} from '../line/nativeAccountsContract';
import { maskEmail } from '../../shared/lineAccountName';
import type { LineLoginResult } from '../../shared/types';

export interface LineSignInDeps {
  login(req: NativeLoginRequest): Promise<NativeLoginReply>;
  settling?(account: string): Promise<void>;
  signedIn?(account: string): Promise<void>;
  settleFailed?(account: string): Promise<void>;
  changed(): Promise<void>;
  botSwitched?(): void;
  log(line: string): void;
  sleep?(ms: number): Promise<void>;
}

export interface SignInOutcome {
  message?: string;
  notice?: string;
}

export const LOGIN_POLL_WAIT_MS = 1500;
const WATCH_WAIT_MS = 2000;
export const SETTLE_CHECKS = 900;
export const CANCEL_CHECKS = 30;
const RECHECK_MS = 1000;
const WATCH_ERRORS = 3;

interface SignIn {
  method: string;
  account?: string;
  over?: boolean;
  watching?: boolean;
}

export { maskEmail };

export function withoutIdentities(text: string): string {
  return text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (email) => maskEmail(email)).replace(/\bu[0-9a-f]{32}\b/g, 'u…');
}

function localized(raw: string): string {
  return withoutIdentities(localizeUserFacingError(raw, getLangCache()));
}

export function signInNotice(notes: readonly string[] | undefined): string {
  const said = (notes ?? []).join('\n');
  const strings = getLangCache();
  const lines: string[] = [];
  if (said.includes(LOGIN_NOTE_SYNC_UNFINISHED)) lines.push(t(strings, 'settings.lineAccounts.login.syncUnfinished'));
  if (said.includes(LOGIN_NOTE_STOPPED_BEFORE_SYNC)) lines.push(t(strings, 'settings.lineAccounts.login.stoppedBeforeSync'));
  return lines.join('\n');
}

function failure(reply: NativeLoginReply): string | undefined {
  if (reply.state === 'failed' && reply.code === 'TOKEN_NOT_FOUND' && reply.account) {
    const restored = (reply.notes ?? []).some((note) => note.includes(LOGIN_NOTE_PREVIOUS_IN_USE));
    return t(getLangCache(), restored ? 'settings.lineAccounts.login.endedAtOnceRestored' : 'settings.lineAccounts.login.endedAtOnce');
  }
  const why = reply.reason || reply.code;
  return why ? localized(why) : undefined;
}

export function loginResult(reply: NativeLoginReply): LineLoginResult {
  const message = failure(reply);
  return {
    ok: true,
    ...(reply.session ? { session: reply.session } : {}),
    ...(reply.state ? { state: reply.state } : {}),
    ...(reply.qrUrl ? { qrUrl: reply.qrUrl } : {}),
    ...(reply.pin ? { pin: reply.pin } : {}),
    ...(reply.account ? { account: reply.account.handle } : {}),
    ...(message ? { message } : {}),
  };
}

export class LineSignIns {
  private readonly signIns = new Map<string, SignIn>();
  private outcome: SignInOutcome = {};

  constructor(private readonly deps: LineSignInDeps) {}

  start(method: string, req: NativeLoginRequest): Promise<LineLoginResult> {
    this.clearOutcome();
    return this.call(method, req, true);
  }

  poll(session: string): Promise<LineLoginResult> {
    return this.call(this.signIns.get(session)?.method ?? 'unknown', { op: 'poll', session, waitMs: LOGIN_POLL_WAIT_MS }, false);
  }

  async cancel(session: string): Promise<void> {
    const method = this.signIns.get(session)?.method ?? 'unknown';
    let reply: NativeLoginReply;
    try {
      reply = await this.deps.login({ op: 'cancel', session });
    } catch {
      return;
    }
    await this.take(method, reply, false);
    if (reply.state === 'cancelled') void this.watch(session, CANCEL_CHECKS);
  }

  copying(account: string): boolean {
    for (const signIn of this.signIns.values()) if (signIn.account === account && !signIn.over) return true;
    return false;
  }

  currentOutcome(): SignInOutcome {
    return this.outcome;
  }

  clearOutcome(): void {
    this.outcome = {};
  }

  private log(method: string, state: string, code?: string): void {
    this.deps.log(`[line] sign-in ${JSON.stringify({ method, state, ...(code ? { code } : {}) })}`);
  }

  private async call(method: string, req: NativeLoginRequest, logStart: boolean): Promise<LineLoginResult> {
    try {
      const reply = await this.deps.login(req);
      await this.take(method, reply, logStart);
      return loginResult(reply);
    } catch (err) {
      this.log(method, 'error', isLineError(err) ? err.code : undefined);
      return { ok: false, message: localized(err instanceof Error ? err.message : String(err)) };
    }
  }

  private async take(method: string, reply: NativeLoginReply, logStart: boolean): Promise<void> {
    const state = reply.state ?? 'unknown';
    const session = reply.session;
    let signIn = session ? this.signIns.get(session) : undefined;
    if (signIn?.over) return;
    if (logStart || state === 'done' || state === 'failed') this.log(method, state, state === 'failed' ? reply.code : undefined);
    if (!session) return;
    if (!signIn) {
      signIn = { method };
      this.signIns.set(session, signIn);
    }
    if (state === 'syncing') {
      if (signIn.account === undefined && reply.account?.id) {
        signIn.account = reply.account.id;
        await this.deps.settling?.(signIn.account);
      }
      void this.watch(session, SETTLE_CHECKS);
      return;
    }
    if (state !== 'done' && state !== 'failed' && state !== 'expired') return;
    signIn.over = true;
    await this.finish(signIn, reply);
  }

  private async finish(signIn: SignIn, reply: NativeLoginReply): Promise<void> {
    const account = reply.account?.id ?? signIn.account;
    if (reply.state === 'done') {
      const notice = signInNotice(reply.notes);
      if (notice) this.outcome = { ...this.outcome, notice };
      if (account) await this.deps.signedIn?.(account);
      await this.deps.changed();
      this.deps.botSwitched?.();
      return;
    }
    if (reply.state !== 'failed' || !account) return;
    if (signIn.account !== undefined) this.outcome = { ...this.outcome, message: failure(reply) ?? t(getLangCache(), 'settings.lineAccounts.login.failed') };
    await this.deps.settleFailed?.(account);
    await this.deps.changed();
    this.deps.botSwitched?.();
  }

  private sleep(ms: number): Promise<void> {
    return this.deps.sleep ? this.deps.sleep(ms) : new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async watch(session: string, checks: number): Promise<void> {
    const signIn = this.signIns.get(session);
    if (!signIn || signIn.watching) return;
    signIn.watching = true;
    try {
      let errors = 0;
      for (let i = 0; i < checks && !signIn.over; i += 1) {
        let reply: NativeLoginReply;
        try {
          reply = await this.deps.login({ op: 'poll', session, waitMs: WATCH_WAIT_MS });
          errors = 0;
        } catch {
          errors += 1;
          if (errors >= WATCH_ERRORS) break;
          await this.sleep(RECHECK_MS);
          continue;
        }
        await this.take(signIn.method, reply, false);
        if (!signIn.over && reply.state !== 'syncing') await this.sleep(RECHECK_MS);
      }
      if (signIn.over || signIn.account === undefined) return;
      signIn.over = true;
      this.deps.log('[line] a sign-in could not be followed to its end after LINE signed the account in; the account is followed again');
      await this.deps.signedIn?.(signIn.account);
      await this.deps.changed();
      this.deps.botSwitched?.();
    } catch (err) {
      this.deps.log(`[line] watching a sign-in failed: ${isLineError(err) ? err.code : 'error'}`);
    } finally {
      signIn.watching = false;
    }
  }
}
