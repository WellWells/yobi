import { ToolResultWithNotes } from '../mcp/inProcessServer';
import { isLineError, isLoginStopped, LineError, lineLoginEndedError, lineUnavailableError } from './errors';
import { accountNotes, ACROSS_ACCOUNTS, mergeAcross, withoutRepeats } from './lineAccountMerge';
import { resolveLineAccount, type LineAccountInfo } from './lineAccountResolve';
import { argOf, invalid, stringArg } from './lineArgs';
import { lineUnavailableHere } from './linePlatform';
import { currentOfUser, sameUserAs } from './lineSameUser';
import type { LineServiceLike } from './lineService';

export interface LineAccountsLike {
  inScope(arg?: string): Promise<{ accounts: LineAccountInfo[]; notes: string[]; total?: number; standIns?: ReadonlyMap<string, LineAccountInfo> }>;
  service(id: string): LineServiceLike;
  ensureFresh?(id: string): Promise<string[]>;
}

export type RunTool = (service: LineServiceLike, name: string, args: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>;

const PC_ACCOUNT: LineAccountInfo = { id: 'pc', kind: 'pc', me: '', email: '', name: '', label: '', handle: 'pc', signedOut: false, conflict: false };

export function singleAccount(service: LineServiceLike): LineAccountsLike {
  return {
    inScope: async (arg) => ({ accounts: [arg?.trim() ? resolveLineAccount(arg, [PC_ACCOUNT]) : PC_ACCOUNT], notes: [] }),
    service: () => service,
  };
}

export const LINE_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'line_send', 'line_react', 'line_unsend',
  'line_add_note', 'line_comment_note', 'line_edit_note', 'line_delete_note', 'line_add_album_photos', 'line_delete_album',
  'line_add_poll', 'line_vote_poll', 'line_change_poll', 'line_delete_poll',
  'line_forward', 'line_send_sticker', 'line_mark_read', 'line_change_announcement', 'line_create_group', 'line_change_group', 'line_change_friend', 'line_share_note',
]);

const STORAGE_TOOLS: ReadonlySet<string> = new Set(['line_locate_paths', 'line_inspect_storage']);

const SEVERAL = 'Several LINE accounts are signed in';

function split(result: unknown): { value: unknown; notes: readonly string[] } {
  return result instanceof ToolResultWithNotes ? { value: result.value, notes: result.notes } : { value: result, notes: [] };
}

function leading(result: unknown, notes: readonly string[]): unknown {
  if (notes.length === 0) return result;
  const own = split(result);
  return new ToolResultWithNotes(own.value, [...notes, ...own.notes]);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

class Call {
  private readonly touched = new Set<LineServiceLike>();
  private readonly caughtUp = new Map<string, Promise<string[]>>();

  constructor(
    private readonly registry: LineAccountsLike,
    readonly accounts: readonly LineAccountInfo[],
    readonly args: Record<string, unknown>,
    private readonly signal: AbortSignal | undefined,
    private readonly run: RunTool,
    readonly same: ReadonlyMap<string, string> = new Map(),
  ) {}

  service(info: LineAccountInfo): LineServiceLike {
    const service = this.registry.service(info.id);
    if (!this.touched.has(service)) {
      service.beginCall?.();
      this.touched.add(service);
    }
    return service;
  }

  catchUp(info: LineAccountInfo): Promise<string[]> {
    const ensure = this.registry.ensureFresh;
    if (info.kind !== 'native' || this.args.offline === true) return Promise.resolve([]);
    if (info.signedOut) return info.ended ? Promise.reject(lineLoginEndedError()) : Promise.resolve([]);
    if (!ensure) return Promise.resolve([]);
    let done = this.caughtUp.get(info.id);
    if (!done) {
      done = ensure.call(this.registry, info.id).catch((err: unknown) => {
        if (isLoginStopped(err)) throw err;
        return [`note: could not catch up with LINE (${messageOf(err)}); reading what this computer has`];
      });
      this.caughtUp.set(info.id, done);
    }
    return done;
  }

  async stopped(info: LineAccountInfo): Promise<boolean> {
    if (info.signedOut || (info.ended === true && this.args.offline === true)) return true;
    return this.catchUp(info).then(() => false, () => true);
  }

  async catchUpAll(): Promise<void> {
    await Promise.all(this.accounts.map((info) => this.catchUp(info).catch(() => [])));
  }

  async on(info: LineAccountInfo, name: string): Promise<unknown> {
    const notes = await this.catchUp(info);
    return leading(await this.run(this.service(info), name, this.args, this.signal), notes);
  }

  release(): void {
    for (const service of this.touched) service.endCall?.();
  }
}

export async function routeTool(registry: LineAccountsLike, name: string, raw: Record<string, unknown>, signal: AbortSignal | undefined, run: RunTool): Promise<unknown> {
  const { account, ...args } = raw;
  const named = stringArg(account).trim();
  const scope = await registry.inScope(named || undefined);
  const standIn = scope.accounts.length === 1 && !(named && args.offline === true) ? scope.standIns?.get(scope.accounts[0].id) : undefined;
  const left = (a: LineAccountInfo): boolean => scope.standIns?.has(a.id) === true && (a.kind !== 'pc' || name === 'line_get_unread');
  const accounts = standIn ? [standIn] : scope.accounts.length > 1 ? scope.accounts.filter((a) => !left(a)) : scope.accounts;
  const same = new Map(accounts.flatMap((a) => {
    const current = scope.standIns?.get(a.id);
    return current && !standIn ? [[a.handle, current.handle] as const] : [];
  }));
  const call = new Call(registry, accounts, args, signal, run, same);
  try {
    if (accounts.length === 0) return await none(name, args, signal, run, call);
    if (STORAGE_TOOLS.has(name)) return await run(call.service(PC_ACCOUNT), name, args, signal);
    if (accounts.length > 1) return leading(await several(call, name), scope.notes);
    const info = accounts[0];
    if (standIn) {
      const gone = scope.accounts[0];
      if (LINE_WRITE_TOOLS.has(name) && args.dry_run !== true) {
        throw invalid(`${gone.handle} is signed out, and the same LINE user is signed in as ${info.handle}: give account "${info.handle}"`);
      }
      const rest = gone.kind === 'pc' ? `older messages it kept: account "${gone.handle}" with offline: true` : 'nothing is missing';
      return leading(await call.on(info, name), [...scope.notes, `note: account: ${info.handle} (the same LINE user as ${gone.handle}, which is signed out; ${rest})`]);
    }
    if (!LINE_WRITE_TOOLS.has(name) || (scope.total ?? 1) < 2) return leading(await call.on(info, name), scope.notes);
    if (args.dry_run === true) return leading(await call.on(info, name), [...scope.notes, `note: account: ${info.handle}`]);
    if (named !== info.handle) {
      throw invalid(`several LINE accounts are signed in: give account exactly as line_accounts names it ("${info.handle}" for this one)`);
    }
    return leading(await call.on(info, name), scope.notes);
  } finally {
    call.release();
  }
}

async function none(name: string, args: Record<string, unknown>, signal: AbortSignal | undefined, run: RunTool, call: Call): Promise<unknown> {
  if (process.platform === 'win32') return run(call.service(PC_ACCOUNT), name, args, signal);
  if (await lineUnavailableHere()) throw lineUnavailableError();
  throw new LineError('ACCOUNT_NOT_FOUND', 'No LINE account is signed in on this computer; sign in from the LINE connector in Settings');
}

async function several(call: Call, name: string): Promise<unknown> {
  const { args } = call;
  if (name === 'line_status') return statusOfEach(call);
  const write = LINE_WRITE_TOOLS.has(name);
  if (write && args.dry_run !== true) throw invalid(`${SEVERAL}: give account (the dry_run result names it)`);
  const chat = stringArg(write ? args.to : argOf(args, 'chat', 'chat_id')).trim();
  if (ACROSS_ACCOUNTS[name] && !chat) return across(call, name);
  let info: LineAccountInfo | null = null;
  if (chat) info = await findChat(call, chat);
  else {
    const message = stringArg(argOf(args, 'message_id', 'id', 'around')).split(',')[0].trim();
    if (message && (name === 'line_read_around' || name === 'line_download')) info = await findMessage(call, message);
  }
  if (!info) throw invalid(`${SEVERAL}: give account (line_accounts lists them) or a chat`);
  return leading(await call.on(info, name), [`note: account: ${info.handle}`]);
}

async function statusOfEach(call: Call): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const info of call.accounts) {
    try {
      out.push({ account: info.handle, ...(split(await call.on(info, 'line_status')).value as object) });
    } catch (err) {
      out.push({ account: info.handle, error: isLineError(err) ? err.code : 'ERROR', message: messageOf(err) });
    }
  }
  return out;
}

async function across(call: Call, name: string): Promise<unknown> {
  await call.catchUpAll();
  const parts: { handle: string; value: unknown }[] = [];
  const notes: string[] = [];
  let first: unknown;
  for (const info of call.accounts) {
    try {
      const { value, notes: own } = split(await call.on(info, name));
      parts.push({ handle: info.handle, value });
      notes.push(...accountNotes(info.handle, own));
    } catch (err) {
      first ??= err;
      notes.push(...accountNotes(info.handle, [`skipped: ${messageOf(err)}${skippedAdvice(info, err, call.accounts, parts)}`]));
    }
  }
  if (parts.length === 0) throw first;
  const merged = mergeAcross(name, withoutRepeats(name, parts, call.same), call.args);
  return leading(merged.value, [...whose(call.accounts, parts), ...notes, ...merged.notes]);
}

function whose(accounts: readonly LineAccountInfo[], read: readonly { handle: string }[]): string[] {
  const known = accounts.filter((a) => a.me && a.name && a.name !== a.handle && read.some((part) => part.handle === a.handle));
  return known.length > 0 ? [`note: accounts: ${known.map((a) => `${a.handle} is ${a.name}`).join(', ')}`] : [];
}

function skippedAdvice(info: LineAccountInfo, err: unknown, accounts: readonly LineAccountInfo[], read: readonly { handle: string }[]): string {
  const same = sameUserAs(info, accounts);
  if (same && read.some((part) => part.handle === same.handle)) {
    return `. ${same.handle} is the same LINE user and was read: at most its newest messages are missing (line_status says how new it is)`;
  }
  if (!isLoginStopped(err)) return '';
  return '. Go on with the other accounts; only if what the user wants must be in this one, ask the user whether to sign it in again there or go on without it';
}

const CANDIDATE_KEYS = ['chat_id', 'name', 'type', 'last_message_at'] as const;

function candidate(handle: string, chat: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = { account: handle };
  for (const key of CANDIDATE_KEYS) if (chat[key] !== undefined) out[key] = chat[key];
  return out;
}

async function findChat(call: Call, chat: string): Promise<LineAccountInfo> {
  const hits: { info: LineAccountInfo; candidates: Record<string, unknown>[] }[] = [];
  let first: unknown;
  await call.catchUpAll();
  for (const info of call.accounts) {
    try {
      const found = (await call.service(info).getReader()).resolveChatInfo(chat, false);
      hits.push({ info, candidates: [candidate(info.handle, found as unknown as Record<string, unknown>)] });
    } catch (err) {
      if (isLineError(err) && err.code === 'CHAT_AMBIGUOUS') {
        hits.push({ info, candidates: (err.candidates ?? []).map((c) => candidate(info.handle, c as Record<string, unknown>)) });
      } else {
        first ??= err;
      }
    }
  }
  if (hits.length === 1) return hits[0].info;
  if (hits.length === 0) throw first ?? new LineError('CHAT_NOT_FOUND', `no chat matches "${chat}"`);
  const stopped = new Set<string>();
  for (const { info } of hits) if (await call.stopped(info)) stopped.add(info.id);
  const users = hits.filter(({ info }) => {
    const rows = hits.map((h) => h.info).filter((a) => a.id === info.id || (info.me !== '' && a.me === info.me));
    return rows.length === 1 || currentOfUser(rows, (a) => stopped.has(a.id))?.id === info.id;
  });
  if (users.length === 1) return users[0].info;
  throw new LineError('CHAT_AMBIGUOUS', `"${chat}" matches chats in ${users.length} LINE accounts; give account`, users.flatMap((h) => h.candidates));
}

async function findMessage(call: Call, id: string): Promise<LineAccountInfo> {
  let first: unknown;
  for (const info of call.accounts) {
    try {
      await call.catchUp(info);
      (await call.service(info).getReader()).messageChat(id);
      return info;
    } catch (err) {
      first ??= err;
    }
  }
  throw first;
}
