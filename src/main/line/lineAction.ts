import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { writeFileAtomic } from '../atomicWrite';
import type { ChangeGate } from './approvedSend';
import { isLineError, LineError, type LineErrorCode } from './errors';
import { newClientMessageID } from './lineClientId';
import { REACTION_NAMES } from './lineMessageParts';
import { freshReader, isNativeSource, ownerNow, sourceOf, underClaimLock, VERIFY_STEP_MS, VERIFY_WAIT_MS, type SendDeps } from './lineSend';
import { appendSendLog, RESULT_PENDING, type SendLogEntry } from './lineSendLog';
import { targetMessage, type ReplyTarget } from './lineSendReply';
import { resolveSendTarget } from './lineSendText';
import type { NativeActionName, NativeActionRequest, NativeActionResult } from './nativeContract';
import { adaptMessage } from './nativeMessageAdapt';
import type { LineReader } from './reader';

const REQ_SEQ_FILE = 'req-seq.txt';
const MAX_REQ_SEQ = 2_000_000_000;

export interface ActionDeps extends Pick<SendDeps, 'tokens' | 'now' | 'storeDir' | 'clientEnv' | 'verifyReader' | 'coreSource'> {
  nativeAction?: (req: NativeActionRequest) => Promise<NativeActionResult>;
}

export interface ActionPlan {
  action: NativeActionName;
  to: string;
  to_name: string;
  chat_type: string;
  message_id: string;
  message: ReplyTarget;
  reaction?: string;
  dry_run: boolean;
  sent: boolean;
  verified: boolean;
}

interface ActionOptions {
  to: string;
  id: string;
  dryRun: boolean;
  mayGo?: ChangeGate;
  signal?: AbortSignal;
  notify?: (note: string) => void;
}

export interface ReactOptions extends ActionOptions {
  reaction?: string;
  remove?: boolean;
}

export type UnsendOptions = ActionOptions;

export async function nextReqSeq(storeDir: string, nowMs: number): Promise<number> {
  return underClaimLock(async () => {
    const file = join(storeDir, REQ_SEQ_FILE);
    let last = 0;
    try {
      last = Number.parseInt((await readFile(file, 'utf-8')).trim(), 10) || 0;
    } catch {
    }
    if (last >= MAX_REQ_SEQ) last = 0;
    const seq = Math.max(nowMs % 1_000_000_000, last + 1, 1);
    await writeFileAtomic(file, String(seq));
    return seq;
  });
}

function planAction(reader: LineReader, fresh: LineReader, action: NativeActionName, cmd: string, verb: string, opt: { to: string; id: string; dryRun: boolean }): { plan: ActionPlan; senderId: string } {
  const { chatId, toName, chatType } = resolveSendTarget(reader, opt.to, cmd);
  const { target, message } = targetMessage(fresh, chatId, opt.id, 'id', verb);
  const plan: ActionPlan = {
    action, to: chatId, to_name: toName, chat_type: chatType, message_id: opt.id, message: target,
    dry_run: opt.dryRun, sent: false, verified: false,
  };
  return { plan, senderId: message.sender_id ?? '' };
}

async function pollFresh(deps: ActionDeps, done: (reader: LineReader) => boolean, signal: AbortSignal | undefined): Promise<boolean> {
  if (!deps.verifyReader) return false;
  const deadline = Date.now() + VERIFY_WAIT_MS;
  for (;;) {
    const reader = freshReader(deps);
    try {
      if (reader && done(reader)) return true;
    } catch {
    }
    if (signal?.aborted || Date.now() + VERIFY_STEP_MS > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, VERIFY_STEP_MS));
  }
}

async function logAction(deps: ActionDeps, entry: SendLogEntry): Promise<void> {
  await appendSendLog(deps.storeDir, entry, deps.now());
}

async function runAction(plan: ActionPlan, reaction: number, me: string, opt: ActionOptions, deps: ActionDeps, done: (reader: LineReader) => boolean): Promise<void> {
  if (!deps.nativeAction) throw new LineError('NATIVE_CORE_UNAVAILABLE', 'LINE native send core is not wired in');
  const source = sourceOf(deps);
  const tokens = isNativeSource(source) ? [] : await deps.tokens();
  if (!isNativeSource(source) && tokens.length === 0) throw new LineError('TOKEN_NOT_FOUND', 'no access token candidates');
  let seq: number;
  try {
    seq = await nextReqSeq(deps.storeDir, deps.now());
  } catch (err) {
    throw new LineError('SEND_FAILED', `not sent: could not take a request number: ${err instanceof Error ? err.message : String(err)}`);
  }
  const clientId = newClientMessageID();
  const entry: SendLogEntry = { to: plan.to, action: plan.action, message_id: plan.message_id, sha256: '', length: 0, result: '', client_message_id: clientId };
  try {
    await logAction(deps, { ...entry, result: RESULT_PENDING, time: '' });
  } catch (err) {
    throw new LineError('SEND_FAILED', `not sent: could not write the send log: ${err instanceof Error ? err.message : String(err)}`);
  }
  let error: LineError | undefined;
  let handedOver = false;
  try {
    opt.mayGo?.(ownerNow(deps, me), plan.to);
    handedOver = true;
    const res = await deps.nativeAction({
      action: plan.action, chatId: plan.to, messageId: plan.message_id, ...(reaction ? { reaction } : {}),
      seq, clientId, clientEnv: deps.clientEnv(), tokens, ...source,
    });
    if (res.outcome !== 'ok') error = new LineError((res.code || 'SEND_UNCERTAIN') as LineErrorCode, adaptMessage(res.reason || res.outcome));
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    if (isLineError(err) && (!handedOver || err.code === 'NATIVE_CORE_UNAVAILABLE' || err.code === 'UNSUPPORTED_PLATFORM')) error = err;
    else if (!handedOver) error = new LineError('SEND_FAILED', `not sent: ${why}`);
    else error = new LineError('SEND_UNCERTAIN', adaptMessage(`the outcome is unknown (${why}); check with line_get_history with chat_id ${plan.to}`));
  }
  try {
    await logAction(deps, { ...entry, result: error?.code ?? 'OK', time: '' });
  } catch {
  }
  if (error) throw error;
  plan.sent = true;
  plan.dry_run = false;
  plan.verified = await pollFresh(deps, done, opt.signal);
}

function ownIds(reader: LineReader, from: string): Set<string> {
  return new Set([from, ...reader.ownIds()]);
}

export async function reactToMessage(reader: LineReader, opt: ReactOptions, deps: ActionDeps): Promise<ActionPlan> {
  const name = opt.reaction ?? '';
  const known = Object.entries(REACTION_NAMES);
  const code = opt.remove ? 0 : Number(known.find(([, n]) => n === name)?.[0] ?? 0);
  if (!opt.remove && code === 0) {
    throw new LineError('INVALID_ARGUMENT', `reaction must be one of ${known.map(([, n]) => n).join(', ')}; got ${JSON.stringify(name)}`);
  }
  const { plan } = planAction(reader, freshReader(deps) ?? reader, opt.remove ? 'remove_reaction' : 'react', 'line_react', 'reacted to', opt);
  if (!opt.remove) plan.reaction = name;
  if (opt.dryRun) return plan;
  const me = reader.myMid();
  const own = ownIds(reader, me);
  await runAction(plan, code, me, opt, deps, (fresh) => fresh.ownReactionCode(opt.id, own) === code);
  return plan;
}

const UNSEND_WINDOW_MS = 3_600_000;

export async function unsendMessage(reader: LineReader, opt: UnsendOptions, deps: ActionDeps): Promise<ActionPlan> {
  const { plan, senderId } = planAction(reader, freshReader(deps) ?? reader, 'unsend', 'line_unsend', 'unsent', opt);
  const me = reader.myMid();
  if (!ownIds(reader, me).has(senderId)) {
    throw new LineError('INVALID_ARGUMENT', `message ${opt.id} is not your own; you can unsend only your own messages`);
  }
  if (opt.dryRun) {
    const sentMs = Date.parse(plan.message.sent_at ?? '');
    if (deps.now() - sentMs > UNSEND_WINDOW_MS) opt.notify?.('note: this message is more than 1 hour old; LINE will probably refuse to unsend it');
    return plan;
  }
  await runAction(plan, 0, me, opt, deps, (fresh) => fresh.isUnsent(opt.id));
  return plan;
}
