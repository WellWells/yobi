import { isLineErrorCode, LineError, lineLoginTooSoonError } from './errors';
import { isPollWrite } from './nativeAccountsContract';
import type {
  NativeAccountsReply,
  NativeAccountsRequest,
  NativeCall,
  NativeFollowReply,
  NativeFollowRequest,
  NativeHistoryReply,
  NativeHistoryRequest,
  NativeLoginReply,
  NativeLoginRequest,
  NativePollReply,
  NativePollRequest,
  NativeSyncReply,
  NativeSyncRequest,
} from './nativeAccountsContract';
import { isCommandWrite, type NativeCommandReply, type NativeCommandRequest } from './nativeCommandContract';
import { NATIVE_CORE_UNAVAILABLE, NATIVE_CORE_UNAVAILABLE_TEXT } from './nativeContract';
import { callNativeCore } from './nativeLineCore';

interface CoreReply {
  code?: string;
  reason?: string;
}

export function replyError(code: string, reason: string | undefined, write: boolean): Error {
  if (code === 'LOGIN_TOO_SOON') return lineLoginTooSoonError(reason);
  if (isLineErrorCode(code)) return new LineError(code, reason || code);
  if (write) return new LineError('SEND_FAILED', `${code}: ${reason ?? ''}`);
  return new Error(`${code}: ${reason ?? ''}`);
}

function parse<T extends CoreReply>(raw: string, name: NativeCall, write: boolean): T {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as T;
  } catch {
  }
  const why = `native ${name} returned malformed output (${raw.length} bytes, redacted)`;
  if (write) throw new LineError('SEND_UNCERTAIN', `the outcome is unknown: ${why}`);
  throw new LineError(NATIVE_CORE_UNAVAILABLE, `${NATIVE_CORE_UNAVAILABLE_TEXT}: ${why}`);
}

async function call<T extends CoreReply>(name: NativeCall, req: object, write = false): Promise<T> {
  const reply = parse<T>(await callNativeCore(name, JSON.stringify(req), { write }), name, write);
  if (reply.code) throw replyError(reply.code, reply.reason, write);
  return reply;
}

export async function nativeLogin(req: NativeLoginRequest): Promise<NativeLoginReply> {
  const reply = parse<NativeLoginReply>(await callNativeCore('login', JSON.stringify(req), { write: false }), 'login', false);
  if (reply.code && !reply.state) throw replyError(reply.code, reply.reason, false);
  return reply;
}

export function nativeAccounts(req: NativeAccountsRequest): Promise<NativeAccountsReply> {
  return call('accounts', req);
}

export function nativeSync(req: NativeSyncRequest): Promise<NativeSyncReply> {
  return call('sync', req);
}

export function nativeFollow(req: NativeFollowRequest): Promise<NativeFollowReply> {
  return call('follow', req);
}

export function nativeHistory(req: NativeHistoryRequest): Promise<NativeHistoryReply> {
  return call('history', req);
}

export async function nativePoll(req: NativePollRequest): Promise<NativePollReply> {
  const write = isPollWrite(req.op) && req.params.dryRun !== true;
  const reply = parse<NativePollReply>(await callNativeCore('poll', JSON.stringify(req), { write }), 'poll', write);
  if (write && reply.outcome === 'uncertain') throw new LineError('SEND_UNCERTAIN', reply.reason || 'the outcome is unknown');
  if (reply.code) throw replyError(reply.code, reply.reason, write);
  return reply;
}

export async function nativeCommand(req: NativeCommandRequest): Promise<NativeCommandReply> {
  const write = isCommandWrite(req.op) && req.params.dryRun !== true;
  const reply = parse<NativeCommandReply>(await callNativeCore('command', JSON.stringify(req), { write }), 'command', write);
  if (write && reply.outcome === 'uncertain') throw new LineError('SEND_UNCERTAIN', reply.reason || 'the outcome is unknown');
  if (!reply.code) return reply;
  const candidates = reply.candidates ?? reply.people;
  if (candidates?.length && isLineErrorCode(reply.code)) throw new LineError(reply.code, reply.reason || reply.code, candidates);
  throw replyError(reply.code, reply.reason, write);
}
