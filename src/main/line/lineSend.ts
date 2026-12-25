import type { OutgoingMessage, SendGate } from './approvedSend';
import { LineError } from './errors';
import { taggedIds } from './lineMention';
import { checkReplyId } from './lineSendReply';
import { nativeTextDryRun, nativeTextSend, type NativeFileSender, type NativeSender } from './lineSendNative';
import type { NativeSourceFields } from './nativeAccountsContract';
import type { NativeClientEnv, NativeSendResult } from './nativeContract';
import { adaptMessage } from './nativeMessageAdapt';
import { normalizeSendText, prepareSend, type NativeKeyPicker, type PreparedSend, type SendPlan } from './lineSendText';
import { appendSendLog, appendSendOutcome, dryRunDuplicate, duplicateMessage, duplicateNote, recentDuplicate, RESULT_PENDING, type SendLogEntry } from './lineSendLog';
import type { LineReader } from './reader';
import { tsToIso } from './schema';
import { rememberSentId } from './sentMessages';


export interface SendDeps {
  tokens: () => Promise<string[]>;
  now: () => number;
  storeDir: string;
  clientEnv: () => NativeClientEnv;
  verifyReader?: () => LineReader | null;
  programPath?: string;
  nativeKeys?: NativeKeyPicker;
  nativeDryRun?: NativeSender;
  nativeSend?: NativeSender;
  nativeSendFile?: NativeFileSender;
  coreSource?: () => NativeSourceFields;
}

export function sourceOf(deps: { coreSource?: () => NativeSourceFields }): NativeSourceFields {
  return deps.coreSource?.() ?? {};
}

export function isNativeSource(source: NativeSourceFields): boolean {
  return source.source === 'native';
}

export interface SendOptions {
  dryRun: boolean;
  allowDuplicate?: boolean;
  replyTo?: string;
  mention?: readonly string[];
  mentionAll?: boolean;
  authorize?: SendGate;
  signal?: AbortSignal;
  notify?: (note: string) => void;
}

export const VERIFY_SKEW_MS = 60_000;
const MAX_INPUT_BYTES = 1 << 20;

let claimChain: Promise<void> = Promise.resolve();

export async function underClaimLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = claimChain.then(fn, fn);
  claimChain = run.then(() => undefined, () => undefined);
  return run;
}


function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}


export function firewallHint(program = process.execPath): string {
  return `Windows blocked the connection before it was made: a firewall or security program (such as Bitdefender or Windows Defender Firewall) does not allow ${program} (the program Yobi runs as) to connect. Allow that program in the firewall (rules follow the program's path), then retry; this is not a LINE sign-in problem`;
}

export async function claimSend(deps: SendDeps, entry: SendLogEntry, allowDuplicate: boolean, mayGo: () => Promise<void>): Promise<void> {
  await underClaimLock(async () => {
    if (!allowDuplicate) {
      const dup = await recentDuplicate(deps.storeDir, entry, deps.now());
      if (dup) throw new LineError('DUPLICATE_SEND', duplicateMessage(dup));
    }
    await mayGo();
    try {
      await appendSendLog(deps.storeDir, { ...entry, result: RESULT_PENDING, time: '' }, deps.now());
    } catch (err) {
      throw new LineError('SEND_FAILED', `not sent: could not write the send log: ${errorMessage(err)}`);
    }
  });
  try {
    await mayGo();
  } catch (err) {
    await appendSendLog(deps.storeDir, { ...entry, result: 'SEND_FAILED', time: '' }, deps.now()).catch(() => undefined);
    throw err;
  }
}

export interface SentMatch {
  chatId: string;
  own: ReadonlySet<string>;
  sinceMs: number;
  serverID: string;
  text: string;
  relatedId: string;
  oid?: string;
}

export function findSent(reader: LineReader | null | undefined, m: SentMatch): Set<string> {
  if (!reader) return new Set();
  try {
    return reader.findSentMessageIds(m.chatId, m.sinceMs, m.own, m.serverID, m.text, m.relatedId, m.oid ?? '');
  } catch {
    return new Set();
  }
}

export function freshReader(deps: Pick<SendDeps, 'verifyReader'>): LineReader | null {
  try {
    return deps.verifyReader?.() ?? null;
  } catch {
    return null;
  }
}

export function ownerNow(deps: Pick<SendDeps, 'coreSource' | 'verifyReader'>, account: string): string {
  return isNativeSource(sourceOf(deps)) ? account : freshReader(deps)?.myMid() ?? account;
}

export async function assertMayGo(opts: Pick<SendOptions, 'authorize' | 'signal'>, deps: SendDeps, who: { from: string; chatId: string }, message: OutgoingMessage): Promise<void> {
  if (opts.authorize) await opts.authorize(ownerNow(deps, who.from), who.chatId, message);
  if (opts.signal?.aborted) throw new LineError('SEND_FAILED', 'not sent: the request was stopped');
}

export const VERIFY_WAIT_MS = 12_000;
export const VERIFY_STEP_MS = 500;

export async function verifySent(deps: SendDeps, m: SentMatch, before: Set<string>, signal?: AbortSignal): Promise<boolean> {
  if (!deps.verifyReader) return false;
  const deadline = Date.now() + VERIFY_WAIT_MS;
  for (;;) {
    for (const id of findSent(freshReader(deps), m)) {
      if (before.has(id)) continue;
      rememberSentId(id);
      return true;
    }
    if (signal?.aborted || Date.now() + VERIFY_STEP_MS > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, VERIFY_STEP_MS));
  }
}

export function checkSendInput(rawText: string, replyTo?: string): { text: string; normalized: boolean } {
  if (replyTo !== undefined) checkReplyId(replyTo);
  if (Buffer.byteLength(rawText, 'utf-8') > MAX_INPUT_BYTES) throw new LineError('INVALID_ARGUMENT', 'message input is larger than 1 MiB');
  return normalizeSendText(rawText);
}

async function applyNativeVectors(deps: SendDeps, prepared: PreparedSend, source: NativeSourceFields, notify: (note: string) => void): Promise<void> {
  const dryRun = deps.nativeDryRun ?? deps.nativeSend;
  if (!dryRun) throw new LineError('NATIVE_CORE_UNAVAILABLE', 'LINE native send core is not wired in');
  const res = await nativeTextDryRun({
    chatId: prepared.chatId, from: prepared.from, text: prepared.text, ready: prepared.keys, mentionMeta: prepared.mentionMeta,
    clientId: prepared.clientId, createdTime: prepared.createdTime, relatedId: prepared.replyTo, source,
  }, dryRun, notify);
  const plan = prepared.plan;
  plan.sender_key_id = res.senderKeyId;
  plan.receiver_key_id = res.receiverKeyId;
  plan.e2ee_version = res.e2eeVersion;
  plan.chunk_sizes = res.chunkSizes;
  plan.body_bytes = res.bodyBytes;
  plan.endpoint = res.endpoint ?? plan.endpoint;
}

export function nativeOutcomeError(deps: SendDeps, res: NativeSendResult): LineError | undefined {
  const reason = adaptMessage(res.reason || res.code || res.outcome);
  switch (res.outcome) {
    case 'ok':
      return undefined;
    case 'uncertain':
    case 'server_error':
      return new LineError('SEND_UNCERTAIN', reason);
    case 'blocked':
      return new LineError('SEND_FAILED', `not delivered: ${firewallHint(deps.programPath)}`);
    case 'failed':
      if (res.code === 'E2EE_DISABLED' || res.code === 'E2EE_KEY_MISSING') return new LineError(res.code, reason);
      return new LineError('SEND_FAILED', reason);
    case 'not_sent':
    case 'auth':
      return new LineError('SEND_FAILED', reason);
    default:
      return new LineError('SEND_UNCERTAIN', reason);
  }
}

function sentClientId(prepared: PreparedSend, res: NativeSendResult | undefined): string {
  return res?.clientId || prepared.clientId;
}

async function sendViaNative(
  deps: SendDeps, prepared: PreparedSend,
  input: Parameters<typeof nativeTextSend>[0], entry: SendLogEntry, notify: (note: string) => void,
): Promise<NativeSendResult> {
  let res: NativeSendResult | undefined;
  let error: LineError | undefined;
  try {
    res = await nativeTextSend(input, deps.nativeSend as NativeSender);
    error = nativeOutcomeError(deps, res);
  } catch (err) {
    error = err instanceof LineError && (err.code === 'NATIVE_CORE_UNAVAILABLE' || err.code === 'UNSUPPORTED_PLATFORM')
      ? err
      : new LineError('SEND_UNCERTAIN', adaptMessage(`the send outcome is unknown (${errorMessage(err)}); check with line_get_history with chat_id ${prepared.chatId} before resending (client message id ${prepared.clientId})`));
  }
  for (const note of res?.notes ?? []) notify(adaptMessage(note));
  const clientId = sentClientId(prepared, res);
  const outcome: SendLogEntry = {
    ...entry, result: 'OK', ...(clientId ? { client_message_id: clientId } : {}),
    server_message_id: res?.serverId && res.serverId !== clientId ? res.serverId : undefined,
  };
  if (error) {
    outcome.result = error.code;
    outcome.maybe_delivered = res?.outcome === 'server_error';
  }
  try {
    await appendSendOutcome(deps.storeDir, entry, outcome, deps.now());
  } catch (err) {
    notify(`note: could not write the send log: ${errorMessage(err)}`);
  }
  if (error?.code === 'SEND_UNCERTAIN') {
    rememberSentId(clientId);
    rememberSentId(outcome.server_message_id);
  }
  if (error) throw error;
  return res as NativeSendResult;
}

export async function sendText(reader: LineReader, to: string, rawText: string, opts: SendOptions, deps: SendDeps): Promise<SendPlan> {
  const notify = opts.notify ?? (() => undefined);
  const { text, normalized } = checkSendInput(rawText, opts.replyTo);
  if (text.includes('\ufffd')) {
    notify('warning: the text contains U+FFFD replacement characters, so it may have been mis-encoded before Yobi read it');
  }
  const replyReader = opts.replyTo ? freshReader(deps) ?? reader : reader;
  const source = sourceOf(deps);
  const native = isNativeSource(source);
  const prepared = await prepareSend(reader, deps.nativeKeys, to, text, normalized, deps.now(), { replyTo: opts.replyTo, replyReader, mention: opts.mention, mentionAll: opts.mentionAll });
  if (prepared.contactWarning) notify(`note: ${prepared.contactWarning}`);
  const plan = prepared.plan;

  const dup = await dryRunDuplicate(deps.storeDir, { account: prepared.from, to: prepared.chatId, sha256: prepared.dedupeKey }, deps.now());
  if (opts.dryRun) {
    await applyNativeVectors(deps, prepared, source, notify);
    if (dup && !opts.allowDuplicate) notify(duplicateNote(dup));
    return plan;
  }
  if (dup && !opts.allowDuplicate) throw new LineError('DUPLICATE_SEND', duplicateMessage(dup));

  if (!deps.nativeSend) throw new LineError('NATIVE_CORE_UNAVAILABLE', 'LINE native send core is not wired in');
  const tokens = native ? [] : await deps.tokens();
  if (!native && tokens.length === 0) throw new LineError('TOKEN_NOT_FOUND', 'no access token candidates');
  const match: SentMatch = {
    chatId: prepared.chatId,
    own: new Set([prepared.from, ...reader.ownIds()]),
    sinceMs: prepared.createdTime - VERIFY_SKEW_MS,
    serverID: '',
    text: prepared.text,
    relatedId: prepared.replyTo,
  };
  const before = native ? new Set<string>() : findSent(freshReader(deps) ?? reader, match);
  const entry: SendLogEntry = {
    account: prepared.from, to: prepared.chatId, sha256: prepared.dedupeKey, length: plan.text_length, result: '',
    client_message_id: prepared.clientId,
  };
  const nativeInput = {
    chatId: prepared.chatId, from: prepared.from, text: prepared.text, ready: prepared.keys, mentionMeta: prepared.mentionMeta,
    clientId: prepared.clientId, createdTime: prepared.createdTime, relatedId: prepared.replyTo,
    tokens, clientEnv: deps.clientEnv(), source,
  };
  const message: OutgoingMessage = { tags: taggedIds(plan.mentions ?? []) };
  await claimSend(deps, entry, opts.allowDuplicate === true, () => assertMayGo(opts, deps, prepared, message));
  const res = await sendViaNative(deps, prepared, nativeInput, entry, notify);
  const clientId = sentClientId(prepared, res);
  if (clientId) rememberSentId(clientId);

  plan.dry_run = false;
  plan.sent = true;
  plan.chunk_sizes = res.chunkSizes ?? plan.chunk_sizes;
  plan.body_bytes = res.bodyBytes ?? plan.body_bytes;
  plan.endpoint = res.endpoint ?? plan.endpoint;
  if (native || clientId !== prepared.clientId) {
    plan.sender_key_id = res.senderKeyId;
    plan.receiver_key_id = res.receiverKeyId;
    plan.e2ee_version = res.e2eeVersion;
  }
  const serverID = res.serverId && res.serverId !== clientId ? res.serverId : '';
  if (serverID) plan.server_message_id = serverID;
  const createdTime = res.createdTimeMs ?? 0;
  if (createdTime > 0) {
    plan.sent_at = tsToIso(createdTime) ?? undefined;
    match.sinceMs = Math.min(match.sinceMs, createdTime - VERIFY_SKEW_MS);
  }
  match.serverID = serverID;
  plan.verified = native ? res.verified === true : await verifySent(deps, match, before, opts.signal);
  return plan;
}
