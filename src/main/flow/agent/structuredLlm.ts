import { isByokTargetUrl } from '../../../shared/types';
import { extractJsonFromLlmResponse } from '../../../shared/llmJsonExtract';
import { wholeCallIn } from '../../../shared/llmJsonWhole';
import { wholeCharsWithin } from '../../../shared/textBudget';
import { preparePromptForProvider, runAutomation } from '../../providers';
import { isByokRetryable, runByokCompletion } from '../../providers/byokClient';
import type {
  ByokImage, ByokNativeReply, ByokPrompt, ByokToolCall, ByokToolResult, ByokToolSpec,
} from '../../providers/byokClient';
import { withByokImages } from '../../providers/byokImages';
import { yieldRunSlot } from '../flowQueue';
import { LaneWaitAborted, llmLane } from '../lanes';
import { FlowAbortError } from '../runtime';
import type { FlowExecutorDeps } from '../types';
import { sendLog } from '../../helpers';
import { maskSecrets } from './secretMask';
import { acceptReply, createByokTranscript, dropPending, openTurn, rejectReply } from './byokTranscript';
import type { ByokTranscript, NativeReply } from './byokTranscript';
import { envelopeFromCalls } from './nativeEnvelope';
import { toolCallCutReason } from '../../providers/byokCore';
import { workerWindowUnavailable } from '../../workerWindowError';
import { clickStopGeneration } from '../../providers/stopGeneration';
import { readProseAsFinish } from './proseFinish';
import type { ReplyMeta } from './proseFinish';

export interface ProviderSession {
  threadUrl: string | null;
  lost: boolean;
  attachments?: string[];
  transcript?: ByokTranscript;
  images?: readonly ByokImage[];
  onQueued?: (ms: number) => void;
}

export function createProviderSession(
  attachments?: string[],
  byokTranscript = false,
  images?: readonly ByokImage[],
): ProviderSession {
  return {
    threadUrl: null,
    lost: false,
    ...(attachments?.length ? { attachments } : {}),
    ...(byokTranscript ? { transcript: createByokTranscript() } : {}),
    ...(images?.length ? { images } : {}),
  };
}

export interface ProviderReply extends ReplyMeta {
  text: string;
  toolCalls?: readonly ByokToolCall[];
  native?: ByokNativeReply;
  cutToolCall?: string;
}

export async function runProviderText(
  providerUrl: string,
  prompt: ByokPrompt,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  signal?: AbortSignal,
  session?: ProviderSession,
): Promise<string> {
  return (await providerReply(providerUrl, prompt, deps, timeoutMs, signal, session)).text;
}

async function askWithSlotLent<T>(
  session: ProviderSession | undefined,
  send: (asking: <R>(ask: () => Promise<R>) => Promise<R>) => Promise<T>,
): Promise<T> {
  const queuedAt = Date.now();
  let askedMs = 0;
  try {
    return await yieldRunSlot(() => send(async (ask) => {
      const startedAt = Date.now();
      try {
        return await ask();
      } finally {
        askedMs = Date.now() - startedAt;
      }
    }));
  } finally {
    session?.onQueued?.(Date.now() - queuedAt - askedMs);
  }
}

async function providerReply(
  providerUrl: string,
  prompt: ByokPrompt,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  signal?: AbortSignal,
  session?: ProviderSession,
  tools?: readonly ByokToolSpec[],
): Promise<ProviderReply> {
  if (isByokTargetUrl(providerUrl)) {
    const byokAbort = new AbortController();
    const onExternalAbort = (): void => byokAbort.abort();
    if (signal) {
      if (signal.aborted) throw new FlowAbortError();
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    try {
      const { response, truncated, toolCalls, native, cutToolCall } = await askWithSlotLent(session, (asking) => asking(() => runByokCompletion(
        providerUrl,
        withByokImages(prompt, session?.images),
        timeoutMs,
        byokAbort.signal,
        session?.transcript
          ? {
            cachePrefix: true,
            conversationId: session.transcript.id,
            ...(session.transcript.heads?.length ? { cacheHeads: session.transcript.heads } : {}),
            ...(tools?.length ? { tools } : {}),
          }
          : {},
      )));
      return {
        text: response,
        ...(truncated === true ? { truncated: true } : {}),
        ...(toolCalls?.length ? { toolCalls } : {}),
        ...(native ? { native } : {}),
        ...(cutToolCall ? { cutToolCall } : {}),
      };
    } finally {
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  if (typeof prompt !== 'string') throw new Error('A multi-turn prompt is only sent to a BYOK provider');
  const resumeThread = session?.threadUrl ?? undefined;
  const uploads = resumeThread ? undefined : session?.attachments;
  const result = await askWithSlotLent(session, (asking) => llmLane.runExclusive(() => asking(async () => {
    if (signal?.aborted) throw new FlowAbortError();
    const prepared = preparePromptForProvider(prompt, providerUrl);
    const win = deps.ensureWorkerWin ? await deps.ensureWorkerWin() : deps.getWorkerWin();
    if (!win || win.isDestroyed()) throw workerWindowUnavailable();
    const stopPage = (): void => {
      if (!win.isDestroyed()) void clickStopGeneration(win.webContents, providerUrl);
    };
    signal?.addEventListener('abort', stopPage, { once: true });
    try {
      return await runAutomation(win, prepared.prompt, timeoutMs, providerUrl, uploads, resumeThread, false, session ? false : undefined);
    } finally {
      signal?.removeEventListener('abort', stopPage);
    }
  }), signal)).catch((err: unknown) => {
    if (err instanceof LaneWaitAborted || signal?.aborted) throw new FlowAbortError();
    throw err;
  });
  if (signal?.aborted) throw new FlowAbortError();
  if (session) {
    if (result.threadLost) {
      session.threadUrl = null;
      session.lost = true;
    } else {
      session.threadUrl = result.threadUrl;
      session.lost = false;
    }
  }
  return { text: result.response, ...(result.cut === true ? { truncated: true } : {}) };
}

const MAX_TRANSPORT_RETRIES = 2;
const TRANSPORT_BACKOFF_MS = 1_000;
export const RATE_LIMIT_WAIT_MAX_MS = 60_000;

export function transportRetryDelayMs(err: unknown, attempt: number, remainingMs: number): number {
  const backoff = TRANSPORT_BACKOFF_MS * (attempt + 1);
  const failure = err as { status?: unknown; retryAfterMs?: unknown } | null;
  if (failure?.status !== 429 || typeof failure.retryAfterMs !== 'number') return backoff;
  return Math.max(0, Math.min(failure.retryAfterMs, RATE_LIMIT_WAIT_MAX_MS, remainingMs));
}

export function shouldRetryTransport(err: unknown, aborted: boolean): boolean {
  if (aborted) return false;
  if (err instanceof FlowAbortError) return false;
  return isByokRetryable(err);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new FlowAbortError());
      return;
    }
    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      cleanup();
      reject(new FlowAbortError());
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function callWithTransportRetry(
  providerUrl: string,
  prompt: ByokPrompt,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  signal?: AbortSignal,
  session?: ProviderSession,
  tools?: readonly ByokToolSpec[],
): Promise<ProviderReply> {
  let lastError: unknown;
  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; attempt <= MAX_TRANSPORT_RETRIES; attempt++) {
    if (signal?.aborted) throw new FlowAbortError();
    try {
      return await providerReply(providerUrl, prompt, deps, timeoutMs, signal, session, tools);
    } catch (err) {
      lastError = err;
      if (!isByokTargetUrl(providerUrl)) {
        sendLog(`⚠️ [Agent] browser automation failed; automatic resend suppressed: ${err instanceof Error ? err.message : String(err)}`);
        throw err;
      }
      if (attempt >= MAX_TRANSPORT_RETRIES || !shouldRetryTransport(err, signal?.aborted ?? false)) throw err;
      await sleep(transportRetryDelayMs(err, attempt, deadline - Date.now()), signal);
    }
  }
  throw lastError;
}

export interface SessionTurn {
  delta: string;
  full: string;
}

export async function runSessionText(
  providerUrl: string,
  turn: SessionTurn,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  session: ProviderSession,
  signal?: AbortSignal,
): Promise<string> {
  return (await sessionReply(providerUrl, turn, deps, timeoutMs, session, signal)).text;
}

async function sessionReply(
  providerUrl: string,
  turn: SessionTurn,
  deps: FlowExecutorDeps,
  timeoutMs: number,
  session: ProviderSession,
  signal?: AbortSignal,
): Promise<ProviderReply> {
  if (isByokTargetUrl(providerUrl)) {
    return callWithTransportRetry(providerUrl, turn.full, deps, timeoutMs, signal, session);
  }
  if (!session.threadUrl) {
    return callWithTransportRetry(providerUrl, turn.full, deps, timeoutMs, signal, session);
  }
  const reply = await callWithTransportRetry(providerUrl, turn.delta, deps, timeoutMs, signal, session);
  if (!session.lost) return reply;
  session.lost = false;
  return callWithTransportRetry(providerUrl, turn.full, deps, timeoutMs, signal, session);
}

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string; otherwise?: T };

export const REJECTED_PREVIEW_HEAD = 40_000;
export const REJECTED_PREVIEW_TAIL = 10_000;
const LINE_SEPARATORS = new RegExp('[\\u2028\\u2029]', 'g');

export function rejectedReplyPreview(raw: string): string {
  const masked = maskSecrets(raw, true);
  const escape = (text: string): string => JSON.stringify(text).slice(1, -1).replace(LINE_SEPARATORS, (ch) => `\\u${ch.charCodeAt(0).toString(16)}`);
  if (masked.length <= REJECTED_PREVIEW_HEAD + REJECTED_PREVIEW_TAIL) return escape(masked);
  const head = wholeCharsWithin(masked, REJECTED_PREVIEW_HEAD);
  const tailStart = masked.length - REJECTED_PREVIEW_TAIL;
  const tail = masked.slice(/[\uDC00-\uDFFF]/.test(masked[tailStart]) ? tailStart + 1 : tailStart);
  const omitted = masked.length - head.length - tail.length;
  return `${escape(head)}…[${omitted} chars]…${escape(tail)}`;
}

export interface AskJsonOptions<T> {
  basePrompt: string;
  basePromptHeads?: readonly number[];
  providerUrl: string;
  deps: FlowExecutorDeps;
  timeoutMs: number;
  validate: (json: unknown) => Validation<T>;
  noJsonError?: (raw: string) => string | undefined;
  implicitFinish?: boolean;
  buildRepair: (prevRaw: string, error: string) => string;
  transcriptRepair?: (error: string) => string;
  maxRepairs?: number;
  onReject?: (error: string, attempt: number, preview: string) => void;
  onAttempt?: (attempt: number) => void;
  signal?: AbortSignal;
  session?: ProviderSession;
  sessionPrompt?: string;
  tools?: readonly ByokToolSpec[];
  toolResults?: readonly ByokToolResult[];
}

export interface AskJsonResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
  reason?: 'invalid_output';
  raw: string;
}

export interface AskStructuredOptions<T> extends Omit<AskJsonOptions<T>, 'validate' | 'implicitFinish'> {
  read: (raw: string, meta?: ReplyMeta) => Validation<T> | Promise<Validation<T>>;
}

const NO_JSON_ERROR = 'No JSON object was found in the response';
const CUT_CALL_ERROR = 'The call in your reply is not one whole JSON object: it is cut off, broken, or gives one field two values. Nothing was run. Send the whole call again; if its text is long, send less of it at a time.';

function toolCallAction(json: unknown): string | null {
  const action = typeof json === 'object' && json !== null ? (json as { action?: unknown }).action : undefined;
  return typeof action === 'string' && !['finish', 'ask_user', 'deliver'].includes(action) ? action : null;
}

function jsonReader<T>(
  validate: (json: unknown) => Validation<T>,
  noJsonError?: (raw: string) => string | undefined,
  implicitFinish = false,
): (raw: string, meta?: ReplyMeta) => Validation<T> {
  return (raw, meta) => {
    const found = extractJsonFromLlmResponse(raw);
    const action = toolCallAction(found);
    const json = action === null ? found : wholeCallIn(raw, action);
    if (action !== null && json === null) return { ok: false, error: CUT_CALL_ERROR };
    const usual = (): Validation<T> => {
      if (json === null) return { ok: false, error: noJsonError?.(raw) ?? NO_JSON_ERROR };
      const checked = validate(json);
      if (checked.ok || (typeof json === 'object' && json !== null && !Array.isArray(json))) return checked;
      return { ok: false, error: noJsonError?.(raw) ?? checked.error };
    };
    return implicitFinish ? readProseAsFinish(raw, json, meta, { validate, noJsonError, usual }) : usual();
  };
}

async function askInTranscript<T>(opts: AskStructuredOptions<T>, transcript: ByokTranscript): Promise<AskJsonResult<T>> {
  const maxRepairs = opts.maxRepairs ?? 2;
  const delta = transcript.messages.length > 0 ? opts.sessionPrompt : undefined;
  if (delta === undefined) {
    transcript.messages = [];
    if (opts.basePromptHeads?.length) transcript.heads = opts.basePromptHeads;
    else delete transcript.heads;
  }
  let messages = openTurn(transcript, delta ?? opts.basePrompt, delta === undefined ? undefined : opts.toolResults);
  const tools = opts.tools?.length ? opts.tools : undefined;
  let lastRaw = '';
  let lastError = 'No response from the model';

  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    let reply: ProviderReply;
    const payload: ByokPrompt = messages.length === 1 && !messages[0].toolResults ? messages[0].content : messages;
    opts.onAttempt?.(attempt);
    try {
      reply = await callWithTransportRetry(opts.providerUrl, payload, opts.deps, opts.timeoutMs, opts.signal, opts.session, tools);
    } catch (err) {
      dropPending(transcript);
      throw err;
    }
    const calls = reply.toolCalls ?? [];
    const native: NativeReply | undefined = calls.length > 0 || reply.native
      ? { toolCalls: calls, ...(reply.native ? { native: reply.native } : {}) }
      : undefined;
    const envelope = calls.length > 0 ? envelopeFromCalls(calls, reply.text) : null;
    const cut = reply.cutToolCall;
    const raw = envelope ? envelope.raw : cut && !reply.text.trim() ? `(cut off at the output limit inside a "${cut}" call)` : reply.text;
    lastRaw = raw;

    const verdict: Validation<T> = cut
      ? { ok: false, error: toolCallCutReason(cut) }
      : envelope && !envelope.ok
        ? { ok: false, error: envelope.error }
        : await opts.read(raw, reply);
    if (verdict.ok) {
      acceptReply(transcript, raw, native);
      return { ok: true, value: verdict.value, raw };
    }
    if (attempt === maxRepairs && verdict.otherwise !== undefined) {
      acceptReply(transcript, raw, native);
      return { ok: true, value: verdict.otherwise, raw };
    }
    lastError = verdict.error;

    if (attempt < maxRepairs) {
      opts.onReject?.(lastError, attempt + 1, rejectedReplyPreview(raw));
      const repair = opts.transcriptRepair ? opts.transcriptRepair(lastError) : opts.buildRepair(raw, lastError);
      messages = rejectReply(transcript, raw, repair, native);
    }
  }

  dropPending(transcript);
  return { ok: false, error: lastError, reason: 'invalid_output', raw: lastRaw };
}

export async function askStructured<T>(opts: AskStructuredOptions<T>): Promise<AskJsonResult<T>> {
  const transcript = isByokTargetUrl(opts.providerUrl) ? opts.session?.transcript : undefined;
  if (transcript) return askInTranscript(opts, transcript);
  const maxRepairs = opts.maxRepairs ?? 2;
  let prompt = opts.session ? (opts.sessionPrompt ?? opts.basePrompt) : opts.basePrompt;
  let lastRaw = '';
  let lastError = 'No response from the model';

  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    const session = opts.session;
    opts.onAttempt?.(attempt);
    const reply = session
      ? await sessionReply(
        opts.providerUrl,
        { delta: prompt, full: attempt === 0 ? opts.basePrompt : prompt },
        opts.deps,
        opts.timeoutMs,
        session,
        opts.signal,
      )
      : await callWithTransportRetry(opts.providerUrl, prompt, opts.deps, opts.timeoutMs, opts.signal);
    const raw = reply.text;
    lastRaw = raw;

    const verdict = await opts.read(raw, reply);
    if (verdict.ok) return { ok: true, value: verdict.value, raw };
    if (attempt === maxRepairs && verdict.otherwise !== undefined) return { ok: true, value: verdict.otherwise, raw };
    lastError = verdict.error;

    if (attempt < maxRepairs) {
      opts.onReject?.(lastError, attempt + 1, rejectedReplyPreview(raw));
      prompt = opts.buildRepair(raw, lastError);
    }
  }

  return { ok: false, error: lastError, reason: 'invalid_output', raw: lastRaw };
}

export function askJson<T>(opts: AskJsonOptions<T>): Promise<AskJsonResult<T>> {
  const { validate, noJsonError, implicitFinish, ...rest } = opts;
  return askStructured({ ...rest, read: jsonReader(validate, noJsonError, implicitFinish === true) });
}
