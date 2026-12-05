import { isLineError, lineLoginEndedError, lineLoginTooSoonError } from './errors';
import type { NativeFollowReply, NativeFollowRequest, NativeFollowState, NativeSyncReply, NativeSyncRequest } from './nativeAccountsContract';

export const CATCH_UP_EVERY_MS = 30_000;
export const CATCH_UP_WAIT_MS = 10_000;

export const SETTLING_READ_NOTE = 'note: this account was just signed in and its first sync with LINE is still running; reading what this computer has so far';
export const SETTLING_SYNC_NOTE = 'note: this account was just signed in and its first sync with LINE is still running; it is not synced again meanwhile';

export interface FollowManagerDeps {
  core(req: NativeFollowRequest): Promise<NativeFollowReply>;
  sync(req: NativeSyncRequest): Promise<NativeSyncReply>;
  now(): number;
  onEnded(account: string): void;
  onFailed?(account: string, error: string): void;
  onRevived?(account: string): void;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function loginEnded(err: unknown): boolean {
  return isLineError(err) && err.code === 'TOKEN_NOT_FOUND';
}

function tooSoon(err: unknown): err is Error {
  return isLineError(err) && err.code === 'LOGIN_TOO_SOON';
}

export class LineFollowManager {
  private latest: NativeFollowState[] = [];
  private readonly reported = new Set<string>();
  private readonly failures = new Map<string, string>();
  private readonly ended = new Set<string>();
  private readonly lastCatchUp = new Map<string, number>();
  private readonly catchingUp = new Map<string, Promise<string[]>>();
  private readonly settling = new Set<string>();

  constructor(private readonly deps: FollowManagerDeps) {}

  async want(accounts: readonly string[]): Promise<void> {
    const next = new Set(accounts);
    for (const id of [...this.ended]) if (!next.has(id)) this.ended.delete(id);
    const states = await this.status();
    const running = new Set(states.filter((s) => s.running).map((s) => s.account));
    for (const id of running) {
      if (!next.has(id)) await this.deps.core({ op: 'stop', account: id }).catch(() => undefined);
    }
    for (const id of next) {
      if (running.has(id) || this.ended.has(id) || this.settling.has(id)) continue;
      try {
        await this.deps.core({ op: 'start', account: id });
        this.reported.delete(id);
      } catch {
      }
    }
    await this.status();
  }

  async signedIn(account: string): Promise<void> {
    this.ended.delete(account);
    this.settling.delete(account);
    await this.deps.core({ op: 'stop', account }).catch(() => undefined);
  }

  async beginSettling(account: string): Promise<void> {
    this.settling.add(account);
    await this.deps.core({ op: 'stop', account }).catch(() => undefined);
  }

  settleFailed(account: string): void {
    this.settling.delete(account);
    this.ended.add(account);
  }

  isSettling(account: string): boolean {
    return this.settling.has(account);
  }

  async status(): Promise<NativeFollowState[]> {
    const { follows } = await this.deps.core({ op: 'status' });
    this.latest = follows;
    for (const state of follows) {
      this.noteFailure(state);
      if (!state.ended || this.reported.has(state.account)) continue;
      this.reported.add(state.account);
      this.ended.add(state.account);
      this.deps.onEnded(state.account);
    }
    return follows;
  }

  private noteFailure(state: NativeFollowState): void {
    if (!state.lastError || state.ended) {
      this.failures.delete(state.account);
      return;
    }
    if (this.failures.get(state.account) === state.lastError) return;
    this.failures.set(state.account, state.lastError);
    this.deps.onFailed?.(state.account, state.lastError);
  }

  async sync(req: NativeSyncRequest): Promise<NativeSyncReply> {
    const account = req.account ?? '';
    if (this.settling.has(account)) return { notes: [SETTLING_SYNC_NOTE] };
    const reply = await this.deps.sync(req);
    if (this.ended.has(account)) {
      await this.signedIn(account);
      this.deps.onRevived?.(account);
    }
    return reply;
  }

  ensureFresh(account: string, timeoutMs = CATCH_UP_WAIT_MS): Promise<string[]> {
    if (this.settling.has(account)) return Promise.resolve([SETTLING_READ_NOTE]);
    if (this.latest.some((s) => s.account === account && s.running)) return Promise.resolve([]);
    let pending = this.catchingUp.get(account);
    if (!pending) {
      const last = this.lastCatchUp.get(account);
      if (!this.ended.has(account) && last !== undefined && this.deps.now() - last < CATCH_UP_EVERY_MS) return Promise.resolve([]);
      this.lastCatchUp.set(account, this.deps.now());
      pending = this.sync({ account })
        .then((reply) => reply.notes ?? [], (err: unknown) => {
          if (!loginEnded(err) && !tooSoon(err)) return [`note: could not catch up with LINE (${messageOf(err)}); reading what this computer has`];
          this.lastCatchUp.delete(account);
          throw tooSoon(err) ? lineLoginTooSoonError(err.message) : lineLoginEndedError();
        })
        .finally(() => this.catchingUp.delete(account));
      this.catchingUp.set(account, pending);
    }
    return this.ended.has(account) ? pending : within(pending, timeoutMs);
  }

  async stopAll(): Promise<void> {
    const states = await this.status().catch(() => this.latest);
    for (const state of states) {
      if (state.running) await this.deps.core({ op: 'stop', account: state.account }).catch(() => undefined);
    }
    await this.status().catch(() => undefined);
  }
}

function within(pending: Promise<string[]>, ms: number): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      resolve([`note: catching up with LINE took over ${Math.round(ms / 1000)} s; reading what this computer has (the catch-up goes on)`]);
    }, ms);
    pending.then((notes) => {
      clearTimeout(timer);
      resolve(notes);
    }, (err: unknown) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}
