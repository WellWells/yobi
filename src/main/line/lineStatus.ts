import { statSync } from 'node:fs';
import { PC_QUIET_MS } from './pcSignIn';
import { tsToIso } from './schema';

export interface StatusSpan {
  messages?: number;
  newest_message_at?: string | null;
  oldest_message_at?: string | null;
  stale_chats?: { count: number; chat_ids: string[] };
}

export interface LineStatusReport {
  source: 'pc' | 'native';
  me?: string;
  name?: string;
  email?: string;
  login?: string;
  signed_out?: boolean;
  ended?: boolean;
  line_running: boolean;
  db_path: string;
  db_size_bytes: number;
  db_modified_at?: string;
  wal_modified_at?: string;
  key_cached: boolean;
  messages?: number;
  newest_message_at?: string;
  oldest_message_at?: string;
  stale_chats?: { count: number; chat_ids: string[] };
  note?: string;
}

export interface DbFiles {
  size: number;
  modMs: number;
  walMs: number;
}

function mtimeMs(path: string): { size: number; ms: number } {
  try {
    const st = statSync(path);
    return { size: st.size, ms: st.mtimeMs };
  } catch {
    return { size: 0, ms: 0 };
  }
}

export function statDbFiles(mainEdb: string): DbFiles {
  const main = mtimeMs(mainEdb);
  return { size: main.size, modMs: main.ms, walMs: mtimeMs(`${mainEdb}-wal`).ms };
}

export function lastWriteMs(files: DbFiles): number {
  return Math.max(files.modMs, files.walMs);
}

export function dataAsOf(files: DbFiles): string {
  return tsToIso(lastWriteMs(files)) || 'unknown';
}

export function signedOutNote(files: DbFiles): string[] {
  return [`note: LINE for PC is signed out; data is as of ${dataAsOf(files)}, and newer messages are missing until the user signs in again`];
}

export function quietNote(files: DbFiles, nowMs: number): string[] {
  if (staleSince(files, true, nowMs) === null) return [];
  return [`note: LINE for PC has stored nothing since ${dataAsOf(files)}; if it is signed out, newer messages are missing`];
}

export function staleSince(files: DbFiles, running: boolean | null, nowMs: number): number | null {
  const last = lastWriteMs(files);
  if (!last || running === null) return null;
  return !running || nowMs - last > PC_QUIET_MS ? last : null;
}

export function stoppedNote(running: boolean | null, files: () => DbFiles | null): string[] {
  if (running !== false) return [];
  const f = files();
  return f ? [`note: LINE is not running; data is as of ${dataAsOf(f)}`] : [];
}

const NOT_LISTED = 'Could not list processes to check for LINE.';
const NOT_RUNNING = 'LINE is not running; the database only updates while LINE runs and syncs.';
const SIGNED_OUT = 'LINE for PC is signed out: newer messages are missing until the user signs in again, there or from Yobi (Settings, LINE connector).';
const QUIET = 'LINE for PC has stored nothing for hours: it may be signed out, and the data may be out of date. The user can look whether LINE for PC is signed in, or sign in from Yobi (Settings, LINE connector).';
const NO_KEY = "No usable cached key; the next read command scans LINE's memory for it (LINE must be running).";

export function buildStatus(input: {
  dbPath: string;
  files: DbFiles;
  running: boolean | null;
  span: StatusSpan | null;
  signedOut?: boolean;
  nowMs?: number;
}): LineStatusReport {
  const { files, running, span, signedOut = false } = input;
  const quiet = input.nowMs !== undefined && quietNote(files, input.nowMs).length > 0;
  let note = signedOut ? SIGNED_OUT : running === null ? NOT_LISTED : !running ? NOT_RUNNING : quiet ? QUIET : '';
  if (!span) note = `${note} ${NO_KEY}`.trim();
  const dbModified = tsToIso(files.modMs);
  const walModified = tsToIso(files.walMs);
  return {
    source: 'pc',
    ...(signedOut ? { signed_out: true } : {}),
    line_running: running === true,
    db_path: input.dbPath,
    db_size_bytes: files.size,
    ...(dbModified ? { db_modified_at: dbModified } : {}),
    ...(walModified ? { wal_modified_at: walModified } : {}),
    key_cached: span !== null,
    ...(span?.messages ? { messages: span.messages } : {}),
    ...(span?.newest_message_at ? { newest_message_at: span.newest_message_at } : {}),
    ...(span?.oldest_message_at ? { oldest_message_at: span.oldest_message_at } : {}),
    ...(span?.stale_chats ? { stale_chats: span.stale_chats } : {}),
    ...(note ? { note } : {}),
  };
}
