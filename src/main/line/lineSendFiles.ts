import { randomBytes } from 'node:crypto';
import { LineError, isLineError } from './errors';
import { checkFileTypes } from './lineFileTypes';
import type { SendGate } from './approvedSend';
import { assertMayGo, claimSend, findSent, freshReader, isNativeSource, nativeOutcomeError, sendText, sourceOf, verifySent, VERIFY_SKEW_MS, type SendDeps, type SentMatch } from './lineSend';
import type { FileSend, PreparedFile } from './lineSendFilePrep';
import { ACTION_FILE, appendSendOutcome, dryRunDuplicate, outcome, recentDuplicate, REFUSED_AS_DUPLICATE, type SendLogEntry } from './lineSendLog';
import { buildNativeFileRequest, nativeFileProbe } from './lineSendNative';
import { replyTarget, type ReplyTarget } from './lineSendReply';
import { CONTENT_FILE, CONTENT_IMAGE, readySendKeys, resolveSendTarget, type SendPlan } from './lineSendText';
import { newClientMessageID } from './lineClientId';
import type { NativeSendResult } from './nativeContract';
import { adaptMessage } from './nativeMessageAdapt';
import type { LineReader } from './reader';
import { tsToIso } from './schema';
import { rememberSentId } from './sentMessages';

export type SendFilesDeps = SendDeps;

export interface SendFilesOptions {
  files: PreparedFile[];
  authorize?: SendGate;
  signal?: AbortSignal;
  dryRun: boolean;
  allowDuplicate?: boolean;
  text?: string;
  replyTo?: string;
  album?: boolean;
  notify?: (note: string) => void;
  random?: (len: number) => Buffer;
}

const LINE_ID_EPOCH_MS = 1_412_831_303_020;

export function newAlbumId(nowMs: number, random: (len: number) => Buffer): string {
  const step = BigInt(Math.max(0, Math.floor((nowMs - LINE_ID_EPOCH_MS) / 10)));
  return ((step << 24n) | BigInt(random(3).readUIntBE(0, 3))).toString();
}

export interface SendFilesPlan {
  to: string;
  to_name: string;
  chat_type: string;
  from: string;
  text_message?: SendPlan;
  reply_to?: ReplyTarget;
  files: FileSend[];
  sender_key_id: number;
  receiver_key_id: number;
  e2ee_version: number;
  dry_run: boolean;
  sent_count: number;
  error?: string;
  message?: string;
}

function fileJson(f: FileSend): FileSend {
  return {
    path: f.path,
    name: f.name,
    kind: f.kind,
    bytes: f.bytes,
    sha256: f.sha256,
    ...(f.duration_ms ? { duration_ms: f.duration_ms } : {}),
    ...(f.gps_removed ? { gps_removed: true } : {}),
    ...(f.width ? { width: f.width } : {}),
    ...(f.height ? { height: f.height } : {}),
    status: f.status,
    ...(f.verified ? { verified: true } : {}),
    ...(f.server_message_id ? { server_message_id: f.server_message_id } : {}),
    ...(f.sent_at ? { sent_at: f.sent_at } : {}),
    ...(f.expires_at ? { expires_at: f.expires_at } : {}),
    ...(f.error ? { error: f.error } : {}),
  };
}

function planJson(p: SendFilesPlan): SendFilesPlan {
  return {
    to: p.to,
    to_name: p.to_name,
    chat_type: p.chat_type,
    from: p.from,
    ...(p.text_message ? { text_message: p.text_message } : {}),
    ...(p.reply_to ? { reply_to: p.reply_to } : {}),
    files: p.files.map(fileJson),
    sender_key_id: p.sender_key_id,
    receiver_key_id: p.receiver_key_id,
    e2ee_version: p.e2ee_version,
    dry_run: p.dry_run,
    sent_count: p.sent_count,
    ...(p.error ? { error: p.error } : {}),
    ...(p.message ? { message: p.message } : {}),
  };
}

function errorParts(err: unknown): { code: string; message: string } {
  if (isLineError(err)) return { code: err.code, message: err.message };
  return { code: 'SEND_FAILED', message: err instanceof Error ? err.message : String(err) };
}

export async function sendFiles(reader: LineReader, to: string, opts: SendFilesOptions, deps: SendFilesDeps): Promise<SendFilesPlan> {
  const notify = opts.notify ?? (() => undefined);
  const random = opts.random ?? randomBytes;
  const jobs = opts.files;
  if (jobs.length === 0) throw new LineError('INVALID_ARGUMENT', 'no files to send');
  const { chatId, toName, chatType, from, contactWarning } = resolveSendTarget(reader, to, 'line_send with file');
  for (const [at, j] of jobs.entries()) await opts.authorize?.(from, chatId, { tags: [], file: { path: j.file.path, at } });
  if (contactWarning) notify(`note: ${contactWarning}`);
  let replyTo = opts.replyTo ?? '';
  const reply = replyTo ? replyTarget(freshReader(deps) ?? reader, chatId, replyTo) : undefined;
  const source = sourceOf(deps);
  const native = isNativeSource(source);
  checkFileTypes(reader.serverSettings(), jobs.map((j) => j.file.name), notify, native);
  const { keys } = await readySendKeys(reader, chatId, deps.nativeKeys);
  if (native) {
    if (!deps.nativeSendFile) throw new LineError('NATIVE_CORE_UNAVAILABLE', 'LINE native send core is not wired in');
    const probe = await buildNativeFileRequest(reader, deps.nativeKeys, {
      chatId, from, job: jobs[0], clientId: newClientMessageID(), createdTime: deps.now(), tokens: [], clientEnv: deps.clientEnv(), source,
    });
    await nativeFileProbe(probe, deps.nativeSendFile, opts.dryRun && !opts.text ? notify : undefined);
  }
  const plan: SendFilesPlan = {
    to: chatId,
    to_name: toName,
    chat_type: chatType,
    from,
    ...(reply ? { reply_to: reply } : {}),
    files: [],
    sender_key_id: keys.myKeyId,
    receiver_key_id: keys.recvKeyId,
    e2ee_version: 2,
    dry_run: opts.dryRun,
    sent_count: 0,
  };
  const inBatch = new Map<string, string>();
  for (const j of opts.allowDuplicate ? [] : jobs) {
    const first = inBatch.get(j.file.sha256);
    if (first !== undefined) {
      const msg = `${j.file.name} is the same file as ${first} in this send`;
      if (!opts.dryRun) throw new LineError('DUPLICATE_SEND', `${msg}; add allow_duplicate only if you really mean to send it twice`);
      notify(`note: ${msg}; ${REFUSED_AS_DUPLICATE}`);
    }
    inBatch.set(j.file.sha256, j.file.name);
    const key = { account: from, to: chatId, action: ACTION_FILE, sha256: j.file.sha256 };
    const dup = opts.dryRun ? await dryRunDuplicate(deps.storeDir, key, deps.now()) : await recentDuplicate(deps.storeDir, key, deps.now());
    if (!dup) continue;
    if (opts.dryRun) {
      notify(`note: ${j.file.name} went to this chat at ${dup.time} (${outcome(dup)}); ${REFUSED_AS_DUPLICATE}`);
    } else {
      throw new LineError('DUPLICATE_SEND', `the same file (${j.file.name}) was already sent, or possibly sent, to ${dup.to} at ${dup.time} (${outcome(dup)}); check with line_get_history with chat_id ${dup.to} and add allow_duplicate only if you really mean to send it again`);
    }
  }
  const own = new Set([from, ...reader.ownIds()]);
  if (opts.text) {
    plan.text_message = await sendText(reader, chatId, opts.text, {
      dryRun: opts.dryRun, allowDuplicate: opts.allowDuplicate, ...(replyTo ? { replyTo } : {}), notify,
      authorize: opts.authorize, signal: opts.signal,
    }, deps);
    delete plan.reply_to;
    replyTo = '';
  }
  if (opts.dryRun) {
    plan.files = jobs.map((j) => ({ ...j.file, status: 'planned' }));
    return planJson(plan);
  }

  const stop = (next: number, err: unknown): SendFilesPlan => {
    if (plan.sent_count === 0 && !plan.text_message && jobs.length === 1) throw err;
    const { code, message } = errorParts(err);
    plan.error = code;
    plan.message = message;
    for (const rest of jobs.slice(next)) plan.files.push({ ...rest.file, status: 'not_sent' });
    return planJson(plan);
  };

  let tokens: string[];
  try {
    tokens = native ? [] : await deps.tokens();
  } catch (err) {
    return stop(0, err);
  }
  const sealed = (res: NativeSendResult, resealed: boolean): void => {
    if (!native && !resealed) return;
    plan.sender_key_id = res.senderKeyId;
    plan.receiver_key_id = res.receiverKeyId;
  };
  const photos = opts.album ? jobs.filter((j) => j.contentType === CONTENT_IMAGE) : [];
  const albumId = photos.length > 1 ? newAlbumId(deps.now(), random) : '';
  let softError: unknown;
  for (const [i, j] of jobs.entries()) {
    let refused = false;
    const mayGo = async (): Promise<void> => {
      try {
        await assertMayGo(opts, deps, { from, chatId }, { tags: [], file: { path: j.file.path, at: i } });
      } catch (err) {
        refused = true;
        throw err;
      }
    };
    const seq = albumId ? photos.indexOf(j) + 1 : 0;
    const album = seq > 0 ? { gid: albumId, seq, total: photos.length } : undefined;
    try {
      plan.files.push(await sendOneFile({ reader, deps, j, chatId, from, relatedId: i === 0 ? replyTo : '', album, own, tokens, allowDuplicate: opts.allowDuplicate === true, notify, mayGo, signal: opts.signal, source: native ? source : undefined, sealed }));
      plan.sent_count++;
    } catch (err) {
      if (refused) return stop(i, err);
      const { code, message } = errorParts(err);
      plan.files.push({ ...j.file, status: code === 'SEND_UNCERTAIN' ? 'uncertain' : 'failed', error: message });
      if (!isNotSent(err)) return stop(i + 1, err);
      softError ??= err;
    }
  }
  if (softError !== undefined) {
    if (plan.sent_count === 0 && !plan.text_message && jobs.length === 1) throw softError;
    const { code, message } = errorParts(softError);
    plan.error = code;
    plan.message = message;
  }
  return planJson(plan);
}

const NOT_SENT = new WeakSet<object>();
function isNotSent(err: unknown): boolean {
  return typeof err === 'object' && err !== null && NOT_SENT.has(err);
}

interface OneFile {
  reader: LineReader;
  deps: SendFilesDeps;
  j: PreparedFile;
  chatId: string;
  from: string;
  relatedId: string;
  album: { gid: string; seq: number; total: number } | undefined;
  own: ReadonlySet<string>;
  tokens: string[];
  allowDuplicate: boolean;
  notify: (note: string) => void;
  mayGo: () => Promise<void>;
  signal?: AbortSignal;
  source?: { source?: 'native'; account?: string };
  sealed?: (res: NativeSendResult, resealed: boolean) => void;
}

async function sendOneFile(a: OneFile): Promise<FileSend> {
  const { reader, deps, j, chatId, from, relatedId } = a;
  if (!deps.nativeSendFile) throw new LineError('NATIVE_CORE_UNAVAILABLE', 'LINE native send core is not wired in');
  const id = newClientMessageID();
  const createdTime = deps.now();
  const req = await buildNativeFileRequest(reader, deps.nativeKeys, { chatId, from, job: j, clientId: id, createdTime, relatedId, album: a.album, tokens: a.tokens, clientEnv: deps.clientEnv(), source: a.source });
  const match: SentMatch = { chatId, own: a.own, sinceMs: createdTime - VERIFY_SKEW_MS, serverID: '', text: '', relatedId, oid: '' };
  const before = a.source ? new Set<string>() : findSent(freshReader(deps) ?? reader, match);
  const entry: SendLogEntry = { account: from, to: chatId, action: ACTION_FILE, sha256: j.file.sha256, length: Math.min(j.file.bytes, 2 ** 31 - 1), result: '', client_message_id: id };
  await claimSend(deps, entry, a.allowDuplicate, a.mayGo);

  let res: NativeSendResult | undefined;
  let error: LineError | undefined;
  try {
    res = await deps.nativeSendFile(req);
    error = nativeOutcomeError(deps, res);
    if (error && res.outcome === 'not_sent') NOT_SENT.add(error);
  } catch (err) {
    error = isLineError(err) && (err.code === 'NATIVE_CORE_UNAVAILABLE' || err.code === 'UNSUPPORTED_PLATFORM')
      ? err
      : new LineError('SEND_UNCERTAIN', adaptMessage(`the send outcome is unknown (${errorParts(err).message}); check with line_get_history with chat_id ${chatId} before resending (client message id ${id})`));
  }
  for (const note of res?.notes ?? []) a.notify(adaptMessage(note));
  const sentId = res?.clientId || id;
  const logged: SendLogEntry = {
    ...entry, result: 'OK', client_message_id: sentId, server_message_id: res?.serverId && res.serverId !== sentId ? res.serverId : undefined,
  };
  if (error) {
    logged.result = error.code;
    logged.maybe_delivered = res?.outcome === 'server_error';
  }
  try {
    await appendSendOutcome(deps.storeDir, entry, logged, deps.now());
  } catch (err) {
    a.notify(`note: could not write the send log: ${errorParts(err).message}`);
  }
  if (error?.code === 'SEND_UNCERTAIN') {
    rememberSentId(sentId);
    rememberSentId(logged.server_message_id);
  }
  if (error || !res) throw error;
  rememberSentId(sentId);

  const out: FileSend = { ...j.file, status: 'sent' };
  const serverID = res.serverId && res.serverId !== sentId ? res.serverId : '';
  if (serverID) out.server_message_id = serverID;
  const sentAt = res.createdTimeMs ?? 0;
  if (sentAt > 0) {
    out.sent_at = tsToIso(sentAt) ?? undefined;
    match.sinceMs = Math.min(match.sinceMs, sentAt - VERIFY_SKEW_MS);
  }
  match.serverID = serverID;
  match.oid = res.oid ?? '';
  a.sealed?.(res, sentId !== id);
  out.verified = a.source ? res.verified === true : await verifySent(deps, match, before, a.signal);
  if (out.verified && j.contentType === CONTENT_FILE) {
    const expires = storedExpire(deps, chatId, res.oid ?? '');
    if (expires > 0) out.expires_at = tsToIso(expires) ?? undefined;
  }
  return out;
}

function storedExpire(deps: SendDeps, chatId: string, oid: string): number {
  try {
    return freshReader(deps)?.storedFileExpire(chatId, oid) ?? 0;
  } catch {
    return 0;
  }
}
