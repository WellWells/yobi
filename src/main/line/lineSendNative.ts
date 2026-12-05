import { isLineErrorCode, LineError } from './errors';
import type { NativeSourceFields } from './nativeAccountsContract';
import { adaptMessage } from './nativeMessageAdapt';
import type { NativeClientEnv, NativeSendFileRequest, NativeSendRequest, NativeSendResult } from './nativeContract';
import { CONTENT_TEXT, NO_SEND_KEYS, readySendKeys, type NativeKeyPicker, type ReadyKeys } from './lineSendText';
import type { PreparedFile } from './lineSendFilePrep';
import type { LineReader } from './reader';

export type NativeSender = (req: NativeSendRequest) => Promise<NativeSendResult>;
export type NativeFileSender = (req: NativeSendFileRequest) => Promise<NativeSendResult>;

export interface NativeTextPlanInput {
  chatId: string;
  from: string;
  text: string;
  ready: ReadyKeys;
  clientId: string;
  createdTime: number;
  relatedId?: string;
  mentionMeta?: string;
  randomSeedB64?: string;
  tokens?: string[];
  clientEnv?: NativeClientEnv;
  source?: NativeSourceFields;
}

export function nativeSourceKeys(chatId: string): ReadyKeys {
  return { version: chatId.startsWith('c') ? 2 : 1, keys: { myPrivB64: '', myKeyId: 0, recvKeyId: 0 } };
}

export const sourceKeyPicker: NativeKeyPicker = async (req) => ({ state: 'ready', ...nativeSourceKeys(req.chatId) });

export function withStoredKeyColumns(pick: NativeKeyPicker): NativeKeyPicker {
  return async (req) => {
    const km = await pick(req);
    if (km.code || (km.state !== 'ready' && km.state !== 'disabled')) return km;
    const stored = { ...(req.keychain ? { keychain: req.keychain } : {}), ...(req.publicKeys ? { publicKeys: req.publicKeys } : {}) };
    return { ...km, keys: { ...(km.keys ?? NO_SEND_KEYS), ...stored } };
  };
}

function toTypeOf(chatId: string): 0 | 2 {
  return chatId.startsWith('c') ? 2 : 0;
}

export function buildNativeTextRequest(input: NativeTextPlanInput): NativeSendRequest {
  const real = input.tokens !== undefined;
  const { version, keys } = input.ready;
  return {
    chatId: input.chatId,
    from: input.from,
    version,
    toType: toTypeOf(input.chatId),
    contentType: CONTENT_TEXT,
    text: input.text,
    keys,
    clientId: input.clientId,
    createdTime: input.createdTime,
    ...(input.relatedId ? { relatedId: input.relatedId } : {}),
    ...(input.mentionMeta ? { mentionMeta: input.mentionMeta } : {}),
    ...(input.randomSeedB64 ? { randomSeedB64: input.randomSeedB64 } : {}),
    ...(real && input.clientEnv ? { clientEnv: input.clientEnv } : {}),
    tokens: input.tokens ?? [],
    dryRun: !real,
    ...input.source,
  };
}

export async function nativeTextSend(input: NativeTextPlanInput & { tokens: string[] }, send: NativeSender): Promise<NativeSendResult> {
  return send(buildNativeTextRequest(input));
}

export async function nativeTextDryRun(input: NativeTextPlanInput, send: NativeSender, notify?: (note: string) => void): Promise<NativeSendResult> {
  return dryRunResult(await send(buildNativeTextRequest(input)), notify);
}

function dryRunResult(res: NativeSendResult, notify?: (note: string) => void): NativeSendResult {
  for (const note of res.notes ?? []) notify?.(adaptMessage(note));
  if (res.outcome !== 'dryrun') {
    if (res.code && isLineErrorCode(res.code)) throw new LineError(res.code, adaptMessage(res.reason || res.code));
    throw new LineError('SEND_FAILED', `native dry run failed: ${res.code || res.outcome}`);
  }
  return res;
}

export async function nativeFileProbe(req: NativeSendFileRequest, send: NativeFileSender, notify?: (note: string) => void): Promise<NativeSendResult> {
  return dryRunResult(await send({ ...req, dryRun: true }), notify);
}

export interface NativeFileInput {
  chatId: string;
  from: string;
  job: PreparedFile;
  clientId: string;
  createdTime: number;
  relatedId?: string;
  album?: { gid: string; seq: number; total: number };
  tokens: string[];
  clientEnv: NativeClientEnv;
  source?: NativeSourceFields;
}

export async function buildNativeFileRequest(reader: LineReader, pick: NativeKeyPicker | undefined, input: NativeFileInput): Promise<NativeSendFileRequest> {
  const { keys } = await readySendKeys(reader, input.chatId, pick);
  const f = input.job.file;
  return {
    chatId: input.chatId,
    from: input.from,
    toType: toTypeOf(input.chatId),
    keys,
    clientId: input.clientId,
    createdTime: input.createdTime,
    ...(input.relatedId ? { relatedId: input.relatedId } : {}),
    clientEnv: input.clientEnv,
    tokens: input.tokens,
    file: {
      path: f.path,
      name: f.name,
      ext: input.job.ext,
      contentType: input.job.contentType,
      bytes: f.bytes,
      ...(input.job.preview ? { previewB64: input.job.preview.toString('base64') } : {}),
      ...(f.width ? { width: f.width } : {}),
      ...(f.height ? { height: f.height } : {}),
      ...(f.duration_ms ? { durationMs: f.duration_ms } : {}),
      ...(input.job.animated ? { animated: true } : {}),
    },
    ...(input.album ? { album: input.album } : {}),
    dryRun: false,
    ...input.source,
  };
}
