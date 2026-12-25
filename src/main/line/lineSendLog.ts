import { mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';
import { LineError } from './errors';
import { tsToIso } from './schema';

export const DUPLICATE_WINDOW_MS = 10 * 60_000;
export const RESULT_PENDING = 'PENDING';
export const ACTION_FILE = 'file';

export interface SendLogEntry {
  time?: string;
  account?: string;
  to: string;
  action?: string;
  message_id?: string;
  sha256: string;
  length: number;
  result: string;
  maybe_delivered?: boolean;
  server_message_id?: string;
  client_message_id?: string;
}

export interface SendKey {
  account?: string;
  to: string;
  action?: string;
  sha256: string;
}

function logPath(dir: string): string {
  return join(dir, 'line-send-log.jsonl');
}

export function matchesKey(k: SendKey, e: SendLogEntry): boolean {
  if (e.to !== k.to || e.sha256 !== k.sha256) return false;
  const legacy = !e.account;
  if (!legacy && k.account && e.account !== k.account) return false;
  const action = e.action ?? '';
  const want = k.action ?? '';
  return action === want || (legacy && action === '' && want === ACTION_FILE);
}

function mayHaveSent(e: SendLogEntry): boolean {
  return e.result === 'OK' || e.result === 'SEND_UNCERTAIN' || e.result === RESULT_PENDING || e.maybe_delivered === true;
}

export function outcome(e: SendLogEntry): string {
  if (e.result === 'OK') return 'result OK';
  if (e.result === RESULT_PENDING) return 'interrupted before LINE answered, so it may have been delivered';
  return `result ${e.result}, so it may have been delivered`;
}

function logLine(e: SendLogEntry, time: string): string {
  return JSON.stringify({
    time,
    ...(e.account ? { account: e.account } : {}),
    to: e.to,
    ...(e.action ? { action: e.action } : {}),
    ...(e.message_id ? { message_id: e.message_id } : {}),
    sha256: e.sha256,
    length: e.length,
    result: e.result,
    ...(e.maybe_delivered ? { maybe_delivered: true } : {}),
    ...(e.server_message_id ? { server_message_id: e.server_message_id } : {}),
    ...(e.client_message_id ? { client_message_id: e.client_message_id } : {}),
  });
}

export async function appendSendLog(dir: string, entry: SendLogEntry, now: number = Date.now()): Promise<void> {
  await mkdir(dir, { recursive: true });
  let line = `${logLine(entry, entry.time || (tsToIso(now) ?? ''))}\n`;
  const fh = await open(logPath(dir), 'a+', 0o600);
  try {
    const { size } = await fh.stat();
    if (size > 0) {
      const last = Buffer.alloc(1);
      await fh.read(last, 0, 1, size - 1);
      if (last[0] !== 0x0a) line = `\n${line}`;
    }
    await fh.appendFile(line, 'utf-8');
  } finally {
    await fh.close();
  }
}

export async function appendSendOutcome(dir: string, pending: SendLogEntry, outcome: SendLogEntry, now: number): Promise<void> {
  const first = pending.client_message_id;
  if (first && outcome.client_message_id && outcome.client_message_id !== first) {
    await appendSendLog(dir, { ...pending, result: 'SEND_FAILED', client_message_id: first }, now);
  }
  await appendSendLog(dir, outcome, now);
}

const LOG_TAIL_BYTES = 1_024 * 1_024;

async function readLog(dir: string): Promise<string> {
  try {
    const fh = await open(logPath(dir), 'r');
    try {
      const stat = await fh.stat();
      if (!stat.isFile()) throw new Error('the send log is not a file');
      const { size } = stat;
      const start = Math.max(0, size - LOG_TAIL_BYTES);
      const tail = Buffer.alloc(size - start);
      const { bytesRead } = await fh.read(tail, 0, tail.length, start);
      const text = tail.subarray(0, bytesRead).toString('utf-8');
      return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
    } finally {
      await fh.close();
    }
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return '';
    throw err;
  }
}

export async function recentDuplicate(dir: string, key: SendKey, now: number): Promise<SendLogEntry | null> {
  let raw: string;
  try {
    raw = await readLog(dir);
  } catch (err) {
    throw new LineError('SEND_FAILED', `not sent: could not read the send log, which guards against sending twice: ${err instanceof Error ? err.message : String(err)}`);
  }
  const entries: SendLogEntry[] = [];
  const byClient = new Map<string, number>();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let e: SendLogEntry;
    try {
      e = JSON.parse(line) as SendLogEntry;
    } catch {
      continue;
    }
    if (!matchesKey(key, e)) continue;
    const clientId = e.client_message_id;
    if (clientId && byClient.has(clientId)) {
      entries[byClient.get(clientId) as number] = e;
      continue;
    }
    if (clientId) byClient.set(clientId, entries.length);
    entries.push(e);
  }
  let hit: SendLogEntry | null = null;
  for (const e of entries) {
    if (!mayHaveSent(e)) continue;
    const t = Date.parse(e.time ?? '');
    if (Number.isNaN(t) || now - t > DUPLICATE_WINDOW_MS) continue;
    hit = e;
  }
  return hit;
}

export async function dryRunDuplicate(dir: string, key: SendKey, now: number): Promise<SendLogEntry | null> {
  try {
    return await recentDuplicate(dir, key, now);
  } catch {
    return null;
  }
}

export function duplicateMessage(dup: SendLogEntry): string {
  return `the same text was already sent, or possibly sent, to ${dup.to} at ${dup.time} (${outcome(dup)}); check with line_get_history with chat_id ${dup.to} and add allow_duplicate only if you really mean to send it again`;
}

export const REFUSED_AS_DUPLICATE = 'a real send will be refused with DUPLICATE_SEND unless allow_duplicate';

export function duplicateNote(dup: SendLogEntry): string {
  return `note: the same text went to this chat at ${dup.time} (${outcome(dup)}); ${REFUSED_AS_DUPLICATE}`;
}
