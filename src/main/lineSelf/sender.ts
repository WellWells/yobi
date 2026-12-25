import { basename } from 'node:path';
import { outgoingFile } from '../botChat/imageDelivery';
import { Mutex } from '../flow/lanes';
import { LineError } from '../line/errors';
import type { SendFilesRequest, SendRequest } from '../line/lineService';
import type { SendFilesPlan } from '../line/lineSendFiles';
import type { SendPlan } from '../line/lineSendText';

export const LINE_SELF_SEND_GAP_MS = 1_000;
const SENT_IDS_KEPT = 500;
export const LINE_SELF_NOT_RUNNING = 'LINE PC bot is not running';
const PHOTO_PATH = /\.(?:jpe?g|png)$/i;

export interface LineSelfSenderDeps {
  send: (req: SendRequest) => Promise<SendPlan>;
  sendFiles: (req: SendFilesRequest) => Promise<SendFilesPlan>;
  scanTokens: () => Promise<string[]>;
  photoFile?: (path: string) => Promise<string>;
  onLog: (message: string) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  gapMs?: number;
}

export interface LineSelfQuote {
  signal?: AbortSignal;
  replyTo?: string;
}

export interface LineSelfFileOptions extends LineSelfQuote {
  asFile?: boolean;
  imageCompression?: string;
  signal?: AbortSignal;
}

export interface LineSelfSender {
  send: (chatId: string, text: string, quote?: LineSelfQuote) => Promise<string>;
  sendFiles: (chatId: string, paths: readonly string[], options?: LineSelfFileOptions) => Promise<number>;
  sentByBot: (messageId: string) => boolean;
  tokens: () => Promise<string[]>;
  stop: () => Promise<void>;
}

function notDelivered(err: unknown): boolean {
  return err instanceof LineError && notDeliveredCode(err.code);
}

function notDeliveredCode(code: string): code is 'SEND_FAILED' | 'TOKEN_NOT_FOUND' {
  return code === 'SEND_FAILED' || code === 'TOKEN_NOT_FOUND';
}

function refusedBeforeSending(err: unknown): boolean {
  return err instanceof LineError && err.code === 'INVALID_ARGUMENT';
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function fileSends(paths: readonly string[], asFile: boolean): string[][] {
  const photos = asFile ? [] : paths.filter((path) => PHOTO_PATH.test(path));
  if (photos.length < 2) return paths.map((path) => [path]);
  const sends: string[][] = [];
  let placed = false;
  for (const path of paths) {
    if (!PHOTO_PATH.test(path)) sends.push([path]);
    else if (!placed) {
      sends.push(photos);
      placed = true;
    }
  }
  return sends;
}

export function createLineSelfSender(deps: LineSelfSenderDeps): LineSelfSender {
  const lock = new Mutex();
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const gap = deps.gapMs ?? LINE_SELF_SEND_GAP_MS;
  const sent = new Set<string>();
  const stopped = new AbortController();
  let tokens: string[] | null = null;
  let lastAt = 0;

  const remember = (id: string | undefined): void => {
    if (!id) return;
    sent.add(id);
    if (sent.size > SENT_IDS_KEPT) sent.delete(sent.values().next().value as string);
  };

  const keptTokens = async (): Promise<string[]> => {
    tokens ??= await deps.scanTokens();
    return tokens;
  };

  const paced = async <T>(send: () => Promise<T>, signal: AbortSignal): Promise<T> => {
    const run = (): Promise<T> => {
      signal.throwIfAborted();
      return send();
    };
    const wait = lastAt + gap - now();
    if (wait > 0) await sleep(wait);
    const usedKeptToken = tokens !== null;
    try {
      try {
        return await run();
      } catch (err: unknown) {
        if (!usedKeptToken || !notDelivered(err)) throw err;
        signal.throwIfAborted();
        deps.onLog('[lineSelf] the kept LINE token was refused — reading a new one');
        tokens = null;
        return await run();
      }
    } finally {
      lastAt = now();
    }
  };

  const quoting = async <T>(replyTo: string | undefined, run: (replyTo?: string) => Promise<T>, signal: AbortSignal): Promise<T> => {
    if (!replyTo) return paced(() => run(), signal);
    try {
      return await paced(() => run(replyTo), signal);
    } catch (err: unknown) {
      if (!refusedBeforeSending(err)) throw err;
      deps.onLog(`[lineSelf] LINE refused the send quoting message ${replyTo} (${errorText(err)}) — trying once without the quote`);
      return paced(() => run(), signal);
    }
  };

  const sendText = (chatId: string, text: string, signal: AbortSignal, replyTo?: string): Promise<SendPlan> =>
    deps.send({ to: chatId, text, dryRun: false, allowDuplicate: true, tokens: keptTokens, signal, ...(replyTo ? { replyTo } : {}) });

  const postFiles = (chatId: string, files: readonly string[], extra: Pick<SendFilesRequest, 'asFile' | 'replyTo' | 'album' | 'signal'>): Promise<SendFilesPlan> =>
    deps.sendFiles({ to: chatId, files, dryRun: false, allowDuplicate: true, tokens: keptTokens, ...extra });

  const sendOne = async (chatId: string, path: string, asFile: boolean, signal: AbortSignal, replyTo?: string): Promise<number> => {
    try {
      const plan = await quoting(replyTo, async (quote) => {
        const result = await postFiles(chatId, [path], { signal, ...(asFile ? { asFile } : {}), ...(quote ? { replyTo: quote } : {}) });
        if (!result.sent_count && result.error && notDeliveredCode(result.error)) throw new LineError(result.error, result.message ?? result.error);
        return result;
      }, signal);
      if (!plan.sent_count) deps.onLog(`[lineSelf] ${basename(path)} did not go to ${chatId}: ${plan.message ?? plan.error ?? 'refused'}`);
      for (const file of plan.files) remember(file.server_message_id);
      return plan.sent_count > 0 ? 1 : 0;
    } catch (err: unknown) {
      signal.throwIfAborted();
      deps.onLog(`[lineSelf] could not send ${basename(path)} to ${chatId}: ${errorText(err)}`);
      return 0;
    }
  };

  const sendEach = async (chatId: string, paths: readonly string[], signal: AbortSignal): Promise<number> => {
    let delivered = 0;
    for (const path of paths) {
      signal.throwIfAborted();
      delivered += await sendOne(chatId, path, false, signal);
    }
    return delivered;
  };

  const sendAlbum = async (chatId: string, paths: readonly string[], signal: AbortSignal): Promise<number> => {
    let plan: SendFilesPlan;
    try {
      plan = await paced(async () => {
        const result = await postFiles(chatId, paths, { album: true, signal });
        if (result.sent_count === 0 && result.error && notDeliveredCode(result.error)) throw new LineError(result.error, result.message ?? result.error);
        return result;
      }, signal);
    } catch (err: unknown) {
      signal.throwIfAborted();
      deps.onLog(`[lineSelf] could not send ${paths.length} photos to ${chatId} as an album: ${errorText(err)}`);
      return refusedBeforeSending(err) ? sendEach(chatId, paths, signal) : 0;
    }
    for (const file of plan.files) remember(file.server_message_id);
    if (plan.error) deps.onLog(`[lineSelf] the album to ${chatId} stopped: ${plan.message ?? plan.error}`);
    const left = plan.files.filter((file) => file.status === 'not_sent').map((file) => file.path);
    return plan.sent_count + (await sendEach(chatId, left, signal));
  };

  const asPhotos = async (paths: readonly string[]): Promise<readonly string[]> => {
    const photoFile = deps.photoFile;
    if (!photoFile) return paths;
    const files: string[] = [];
    for (const path of paths) files.push(await photoFile(path).catch(() => path));
    return files;
  };

  const compressed = async (paths: readonly string[], { asFile, imageCompression, signal }: LineSelfFileOptions): Promise<readonly string[]> => {
    if (imageCompression === 'original' || (!imageCompression && !asFile)) return paths;
    const files: string[] = [];
    for (const path of paths) {
      try {
        files.push(await outgoingFile(path, imageCompression, signal));
      } catch (err: unknown) {
        signal?.throwIfAborted();
        deps.onLog(`[lineSelf] could not compress ${basename(path)}: ${errorText(err)}`);
      }
    }
    return files;
  };

  const inTurn = <T>(signal: AbortSignal | undefined, run: (signal: AbortSignal) => Promise<T>): Promise<T> => lock.runExclusive(() => {
    const either = signal ? AbortSignal.any([signal, stopped.signal]) : stopped.signal;
    either.throwIfAborted();
    return run(either);
  });

  return {
    send: (chatId, text, quote = {}) => inTurn(quote.signal, async (signal) => {
      const plan = await quoting(quote.replyTo, (replyTo) => sendText(chatId, text, signal, replyTo), signal);
      remember(plan.server_message_id);
      return plan.server_message_id ?? '';
    }),
    sendFiles: (chatId, paths, options = {}) => inTurn(options.signal, async (signal) => {
      const asFile = options.asFile === true;
      const ready = await compressed(paths, { ...options, signal });
      const sendable = asFile ? ready : await asPhotos(ready);
      let delivered = 0;
      for (const [i, files] of fileSends(sendable, asFile).entries()) {
        signal.throwIfAborted();
        delivered += files.length > 1
          ? await sendAlbum(chatId, files, signal)
          : await sendOne(chatId, files[0], asFile, signal, i === 0 ? options.replyTo : undefined);
      }
      return delivered;
    }),
    sentByBot: (messageId) => sent.has(messageId),
    tokens: keptTokens,
    stop: () => {
      stopped.abort(new Error(LINE_SELF_NOT_RUNNING));
      return lock.runExclusive(async () => undefined);
    },
  };
}
