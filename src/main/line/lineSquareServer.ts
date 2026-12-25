import { LineError, isLineError, isLineErrorCode } from './errors';
import { emptyOnlineReport, ONLINE_BUDGET_SECONDS, timeIso, type OnlineReport } from './lineFreshness';
import {
  SQ_DIR_BACKWARD,
  SQUARE_PAGE_SIZE,
  SquareError,
  type FetchReply,
  type FetchRequest,
  type SquareMessage,
} from './lineSquare';
import type { NativeSourceFields } from './nativeAccountsContract';
import type { NativeClientEnv, NativeSquareRequest, NativeSquareResult } from './nativeContract';
import { adaptMessage } from './nativeMessageAdapt';

export const SQUARE_PAUSE_MS = 1200;
export const MAX_THREAD_PAGES = 50;
const THREAD_FORWARD_WINDOW = 50;
const ONLINE_BUDGET_MS = ONLINE_BUDGET_SECONDS * 1000;

export type SquareCaller = (q: FetchRequest) => Promise<FetchReply>;

const TOKEN_HINT = 'make sure LINE is running and signed in, use it briefly, then retry';

export interface SquareCallerDeps {
  tokens: string[];
  clientEnv: NativeClientEnv;
  fetch: (req: NativeSquareRequest) => Promise<NativeSquareResult>;
  sleep?: (ms: number) => Promise<void>;
  source?: NativeSourceFields;
}

export function squareCaller(deps: SquareCallerDeps): SquareCaller {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let token = '';
  let calls = 0;
  return async (query) => {
    if (calls > 0) await sleep(SQUARE_PAUSE_MS);
    calls++;
    const native = isNativeSource(deps.source);
    const res = await deps.fetch(native
      ? { query, tokens: [], ...deps.source }
      : { query, tokens: deps.tokens, clientEnv: deps.clientEnv, ...(token ? { token } : {}) });
    if (!native) token = deps.tokens[res.tokenIndex] ?? token;
    if (res.refused) throw new SquareError(res.refused.app, res.refused.code, res.refused.reason);
    if (res.outcome !== 'ok' || !res.reply) {
      const why = adaptMessage(res.reason || res.outcome);
      throw res.code && isLineErrorCode(res.code) ? new LineError(res.code, why) : new Error(why);
    }
    return res.reply;
  };
}

function isNativeSource(source: NativeSourceFields | undefined): source is NativeSourceFields {
  return source?.source === 'native';
}

export async function connectSquare(deps: Omit<SquareCallerDeps, 'tokens'> & { tokens: () => Promise<string[]> }): Promise<SquareCaller> {
  if (isNativeSource(deps.source)) return squareCaller({ ...deps, tokens: [] });
  const tokens = await deps.tokens();
  if (tokens.length === 0) throw new LineError('TOKEN_NOT_FOUND', `no access token candidates; ${TOKEN_HINT}`);
  return squareCaller({ ...deps, tokens });
}

export class Session {
  caller: SquareCaller | null = null;
  down = '';
  stopped = false;
  readonly replies = new Map<string, FetchReply | SquareError>();
  calls = 0;
}

export interface OnlineOptions {
  enabled: boolean;
  maxThreads?: number;
  notify?: (line: string) => void;
  session?: Session;
  connect?: () => Promise<SquareCaller>;
  signal?: AbortSignal;
  now?: () => number;
  budgetMs?: number;
  savedHistory?: boolean;
}

export class OnlineServer {
  readonly report: OnlineReport = emptyOnlineReport();
  readonly session: Session;
  readonly notify: (line: string) => void;
  readonly removed = new Map<string, string>();
  readonly replies: SquareMessage[] = [];
  private readonly deadline: number;
  private readonly now: () => number;

  constructor(readonly opt: OnlineOptions) {
    this.session = opt.session ?? new Session();
    this.notify = opt.notify ?? (() => {});
    this.now = opt.now ?? Date.now;
    this.deadline = this.now() + (opt.budgetMs ?? ONLINE_BUDGET_MS);
  }

  finalReport(): OnlineReport {
    return { ...this.report, calls: this.session.calls };
  }

  isDown(): boolean {
    return this.session.down !== '' || this.session.stopped;
  }

  failed(id: string, se: SquareError): void {
    this.report.failed.push(`${id}: ${se.message}`);
  }

  private fail(err: unknown): Error {
    const why = isLineError(err) ? err.message : err instanceof Error ? err.message : String(err);
    this.session.down = why;
    this.report.unavailable = why;
    return SERVER_DOWN;
  }

  async call(q: FetchRequest): Promise<FetchReply> {
    const s = this.session;
    const key = JSON.stringify([q.chatMid, q.threadMid ?? '', q.syncToken ?? '', q.continuation ?? '', q.limit, q.direction ?? 0]);
    let answer = s.replies.get(key);
    if (!answer) {
      if (s.down) {
        this.report.unavailable = s.down;
        throw SERVER_DOWN;
      }
      if (s.stopped || this.opt.signal?.aborted || this.now() >= this.deadline) {
        if (!s.stopped) this.report.timeUp = !this.opt.signal?.aborted;
        s.stopped = true;
        throw SERVER_DOWN;
      }
      if (!s.caller) {
        if (!this.opt.connect) throw this.fail(new Error('this app cannot reach LINE\'s server here'));
        try {
          s.caller = await this.opt.connect();
        } catch (err) {
          throw this.fail(err);
        }
      }
      try {
        answer = await s.caller(q);
      } catch (err) {
        if (!(err instanceof SquareError)) throw this.fail(err);
        answer = err;
      } finally {
        s.calls++;
      }
      s.replies.set(key, answer);
    }
    if (answer instanceof SquareError) throw answer;
    return structuredClone(answer);
  }

  async thread(t: ThreadMeta, loMs: number): Promise<{ replies: SquareMessage[]; err?: unknown }> {
    const out: SquareMessage[] = [];
    const seen = new Set<string>();
    let oldest = 0;
    const add = (rep: FetchReply): void => {
      for (const id of rep.unsent ?? []) this.removed.set(id, t.id);
      for (const m of rep.messages) {
        if (m.threadRoot || m.id === t.rootId || (m.chatMid !== '' && m.chatMid !== t.chat) || (m.threadMid !== '' && m.threadMid !== t.id)) continue;
        if (m.row._attribute === 1) this.removed.set(m.id, t.id);
        if (seen.has(m.id)) continue;
        seen.add(m.id);
        const reply = { ...m, threadMid: t.id, chatMid: t.chat };
        out.push(reply);
        if (this.opt.savedHistory) this.replies.push(reply);
        const created = m.row._createdTime ?? 0;
        if (oldest === 0 || created < oldest) oldest = created;
      }
    };
    let rep: FetchReply;
    try {
      rep = await this.call({ chatMid: t.chat, threadMid: t.id, limit: SQUARE_PAGE_SIZE });
    } catch (err) {
      return { replies: out, err };
    }
    add(rep);
    let end = rep.events === 0 || (rep.events < THREAD_FORWARD_WINDOW && out.length >= t.replies);
    let sync = rep.syncToken;
    let cont = '';
    for (let page = 1; !end; page++) {
      if (loMs > 0 && oldest > 0 && oldest < loMs) return { replies: out };
      if (sync === '' || page >= MAX_THREAD_PAGES) {
        this.report.cut.push(`${t.id}: stopped after ${page} calls at ${timeIso(oldest)}`);
        return { replies: out };
      }
      try {
        rep = await this.call({ chatMid: t.chat, threadMid: t.id, syncToken: sync, continuation: cont, direction: SQ_DIR_BACKWARD, limit: SQUARE_PAGE_SIZE });
      } catch (err) {
        return { replies: out, err };
      }
      add(rep);
      end = rep.events === 0 || rep.continuation === '' || (rep.syncToken === sync && rep.continuation === cont);
      sync = rep.syncToken;
      cont = rep.continuation;
    }
    const short = t.replies - out.length;
    if (short > 0) {
      this.report.shortThreads++;
      this.report.shortReplies += short;
    }
    return { replies: out };
  }
}

export const SERVER_DOWN = new Error("LINE's server is not available");

export interface ThreadMeta {
  id: string;
  chat: string;
  rootId: string;
  lastAt: number;
  replies: number;
  rootAt: number;
}
