import type Anthropic from '@anthropic-ai/sdk';
import type {
  BetaContentBlock, BetaContentBlockParam, BetaMessageContentParam, BetaMessageParam, BetaTool, BetaToolUseBlock,
  BetaUsage, MessageCreateParamsBase,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { sendLog } from '../helpers';
import { BYOK_REQUEST_FAILED_PREFIX, ByokFailure, ByokRefusal, byokMessages, cutReply } from './byokCore';
import type {
  ByokChatMessage, ByokPrompt, ByokStreamResult, ByokToolCall, ByokToolSpec, ByokUsage,
} from './byokCore';

export const ANTHROPIC_MAX_TOKENS = 32_000;

export const SERVER_FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const SERVER_FALLBACK_MODELS = new Set([
  'claude-fable-5-2', 'claude-fable-5-1', 'claude-fable-5',
  'claude-mythos-5-2', 'claude-mythos-5-1', 'claude-mythos-5',
  'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5',
]);

export function takesServerFallback(model: string): boolean {
  return SERVER_FALLBACK_MODELS.has(model.trim());
}

export function isAnthropicApiUrl(url: string): boolean {
  try {
    return new URL(url.trim()).hostname.toLowerCase() === 'api.anthropic.com';
  } catch {
    return false;
  }
}

type StreamParams = MessageCreateParamsBase & { betas?: string[] };

function anthropicTools(tools: readonly ByokToolSpec[], cachePrefix: boolean): BetaTool[] {
  return tools.map((tool, index) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.parameters as BetaTool.InputSchema,
    ...(cachePrefix && index === tools.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
  }));
}

function toolResultContent(message: ByokChatMessage): BetaContentBlockParam[] {
  const results: BetaContentBlockParam[] = (message.toolResults ?? []).map((result) => ({
    type: 'tool_result' as const,
    tool_use_id: result.id,
    content: result.content,
    ...(result.isError ? { is_error: true } : {}),
  }));
  return message.content.trim() ? [...results, { type: 'text', text: message.content }] : results;
}

const MAX_HEAD_BREAKPOINTS = 2;

function splitAtHeads(content: string, heads: readonly number[]): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const end of heads.slice(-MAX_HEAD_BREAKPOINTS)) {
    if (end <= start || !content.slice(start, end).trim() || !content.slice(end).trim()) continue;
    parts.push(content.slice(start, end));
    start = end;
  }
  return [...parts, content.slice(start)];
}

export function anthropicRequestBody(
  model: string, prompt: ByokPrompt, cachePrefix: boolean, tools?: readonly ByokToolSpec[], cacheHeads: readonly number[] = [],
): StreamParams {
  const messages: BetaMessageParam[] = byokMessages(prompt).map((message, index) => {
    const { role, content, images } = message;
    if (role === 'assistant' && message.toolCalls?.length && message.native) {
      return { role, content: message.native.message as BetaContentBlockParam[] };
    }
    if (message.toolResults?.length) return { role, content: toolResultContent(message) };
    const blocks = cachePrefix && index === 0 && role === 'user' ? splitAtHeads(content, cacheHeads) : [content];
    if (!images?.length && blocks.length === 1) return { role, content };
    const parts: Exclude<BetaMessageContentParam, string> = (images ?? []).map((image) => ({
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: image.mimeType as 'image/png', data: image.data },
    }));
    blocks.forEach((text, at) => {
      if (!text.trim()) return;
      parts.push({ type: 'text', text, ...(at < blocks.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}) });
    });
    return { role, content: parts };
  });
  const fallback = takesServerFallback(model);
  return {
    model,
    max_tokens: ANTHROPIC_MAX_TOKENS,
    messages,
    ...(tools?.length ? { tools: anthropicTools(tools, cachePrefix) } : {}),
    ...(cachePrefix ? { cache_control: { type: 'ephemeral' as const } } : {}),
    ...(fallback ? { fallbacks: 'default' as const, betas: [SERVER_FALLBACK_BETA] } : {}),
  };
}

type Counts = Pick<BetaUsage, 'input_tokens' | 'output_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'>;

function countsOf(raw: unknown): Counts | null {
  if (!raw || typeof raw !== 'object') return null;
  const usage = raw as Record<string, unknown>;
  const read = (name: string): number | null => {
    const value = usage[name];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  };
  const input = read('input_tokens');
  const output = read('output_tokens');
  if (input === null || output === null) return null;
  return {
    input_tokens: input,
    output_tokens: output,
    cache_creation_input_tokens: read('cache_creation_input_tokens'),
    cache_read_input_tokens: read('cache_read_input_tokens'),
  };
}

export function parseAnthropicUsage(raw: unknown): ByokUsage | null {
  const iterations = raw && typeof raw === 'object' ? (raw as { iterations?: unknown }).iterations : undefined;
  const attempts = Array.isArray(iterations)
    ? iterations
      .filter((entry) => entry?.type === 'message' || entry?.type === 'fallback_message')
      .map(countsOf)
      .filter((counts): counts is Counts => counts !== null)
    : [];
  const parts = attempts.length > 0 ? attempts : [countsOf(raw)].filter((counts): counts is Counts => counts !== null);
  if (parts.length === 0) return null;
  let input = 0;
  let output = 0;
  let cached: number | undefined;
  let written: number | undefined;
  for (const part of parts) {
    input += part.input_tokens + (part.cache_creation_input_tokens ?? 0) + (part.cache_read_input_tokens ?? 0);
    output += part.output_tokens;
    if (typeof part.cache_read_input_tokens === 'number') cached = (cached ?? 0) + part.cache_read_input_tokens;
    if (typeof part.cache_creation_input_tokens === 'number') written = (written ?? 0) + part.cache_creation_input_tokens;
  }
  return {
    input,
    output,
    ...(cached === undefined ? {} : { cachedInput: cached }),
    ...(written ? { cacheWriteInput: written } : {}),
  };
}

export function anthropicReplyText(content: readonly BetaContentBlock[]): string {
  return content
    .filter((block): block is Extract<BetaContentBlock, { type: 'text' }> => block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();
}

const DROPPED_BEFORE_FALLBACK = new Set(['thinking', 'redacted_thinking', 'connector_text', 'tool_use']);

export function blocksToEcho(blocks: readonly BetaContentBlock[]): BetaContentBlock[] {
  const lastFallback = blocks.map((block) => block.type as string).lastIndexOf('fallback');
  return blocks.filter((block, index) => index > lastFallback || !DROPPED_BEFORE_FALLBACK.has(block.type));
}

export function settleAnthropicReply(message: {
  content: readonly BetaContentBlock[];
  stop_reason: string | null;
  stop_details?: { category?: string | null } | null;
  usage: unknown;
}, model = ''): ByokStreamResult {
  if (message.stop_reason === 'refusal') {
    const category = message.stop_details?.category;
    throw new ByokRefusal(category ? `refusal (${category})` : 'refusal');
  }
  const content = anthropicReplyText(message.content);
  if (!message.stop_reason) {
    sendLog(`⚠️ BYOK stream stopped mid-reply after ${content.length} characters; tail: ${content.slice(-200).replace(/\s+/g, ' ')}`);
    throw new ByokFailure(`${BYOK_REQUEST_FAILED_PREFIX}the reply stopped before it finished`);
  }
  const usage = parseAnthropicUsage(message.usage);
  const blocks = blocksToEcho(JSON.parse(JSON.stringify(message.content)) as BetaContentBlock[]);
  const calls = blocks.filter((block): block is BetaToolUseBlock => block.type === 'tool_use');
  if (calls.length === 0) return { content, usage };
  if (message.stop_reason !== 'tool_use') return cutReply(content, usage, calls);
  const toolCalls: ByokToolCall[] = calls.map((block) => ({ id: block.id, name: block.name, ...inputOf(block.input) }));
  return { content, usage, toolCalls, native: { dialect: 'anthropic', model, message: blocks } };
}

function inputOf(input: unknown): Pick<ByokToolCall, 'input' | 'invalidArguments'> {
  if (input && typeof input === 'object' && !Array.isArray(input)) return { input: input as Record<string, unknown> };
  return { input: {}, invalidArguments: JSON.stringify(input ?? null) };
}

type Sdk = typeof import('@anthropic-ai/sdk');

function byokFailureFrom(
  sdk: Sdk, err: unknown, retryAfter: (value: string | null) => number | undefined, timeoutMs?: number,
): Error {
  const { APIError, APIConnectionTimeoutError, AnthropicError } = sdk.default;
  if (err instanceof APIConnectionTimeoutError && timeoutMs !== undefined) {
    return new Error(`${BYOK_REQUEST_FAILED_PREFIX}timed out after ${Math.ceil(timeoutMs / 1_000)} seconds`);
  }
  if (!(err instanceof APIError)) {
    if (!(err instanceof AnthropicError)) return err instanceof Error ? err : new Error(String(err));
    sendLog(`⚠️ BYOK stream broke off: ${err.message}`);
    return new ByokFailure(`${BYOK_REQUEST_FAILED_PREFIX}the reply stopped before it finished`);
  }
  const body = err.error as { error?: { message?: unknown } } | undefined;
  const detail = typeof body?.error?.message === 'string' && body.error.message.trim() ? body.error.message.trim() : err.message;
  if (err.requestID) sendLog(`⚠️ Anthropic request ${err.requestID} failed${err.status ? ` (HTTP ${err.status})` : ''}`);
  if (err.status === undefined) {
    const cause = (err as { cause?: { code?: string; cause?: { code?: string } } }).cause;
    const code = cause?.code ?? cause?.cause?.code;
    return new ByokFailure(`${BYOK_REQUEST_FAILED_PREFIX}${code ?? detail}`);
  }
  return new ByokFailure(`${BYOK_REQUEST_FAILED_PREFIX}HTTP ${err.status} — ${detail}`, {
    status: err.status,
    retryAfterMs: retryAfter(err.headers?.get('retry-after') ?? null),
  });
}

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function anthropicClient(sdk: Sdk, apiKey: string, baseUrl: string, timeoutMs: number, fetch?: Fetch): Anthropic {
  return new sdk.default({
    apiKey,
    baseURL: new URL(baseUrl.trim()).origin,
    maxRetries: 0,
    timeout: timeoutMs,
    fetch: fetch ?? ((input, init) => globalThis.fetch(input, init)),
  });
}

const noRetryAfter = (): undefined => undefined;

export async function listAnthropicModels(apiKey: string, baseUrl: string, timeoutMs: number): Promise<string[]> {
  const sdk = await import('@anthropic-ai/sdk');
  try {
    const ids: string[] = [];
    for await (const model of anthropicClient(sdk, apiKey, baseUrl, timeoutMs).models.list({ limit: 1_000 })) ids.push(model.id);
    return ids;
  } catch (err: unknown) {
    throw byokFailureFrom(sdk, err, noRetryAfter, timeoutMs);
  }
}

export async function anthropicModelInputTokens(
  apiKey: string, baseUrl: string, model: string, timeoutMs: number,
): Promise<number | undefined> {
  const sdk = await import('@anthropic-ai/sdk');
  try {
    const info = await anthropicClient(sdk, apiKey, baseUrl, timeoutMs).models.retrieve(model);
    const tokens = info.max_input_tokens;
    return typeof tokens === 'number' && Number.isFinite(tokens) && tokens > 0 ? Math.floor(tokens) : undefined;
  } catch (err: unknown) {
    throw byokFailureFrom(sdk, err, noRetryAfter, timeoutMs);
  }
}

export interface AnthropicChatRequest {
  apiKey: string;
  baseUrl: string;
  model: string;
  prompt: ByokPrompt;
  cachePrefix: boolean;
  cacheHeads?: readonly number[];
  tools?: readonly ByokToolSpec[];
  idleTimeoutMs: number;
  totalTimeoutMs: number;
  signal?: AbortSignal;
  retryAfter: (value: string | null) => number | undefined;
}

export async function streamAnthropicChat(request: AnthropicChatRequest): Promise<ByokStreamResult> {
  const sdk = await import('@anthropic-ai/sdk');
  const { signal, idleTimeoutMs, totalTimeoutMs } = request;
  const controller = new AbortController();
  let abortedByIdle = false;
  let abortedByDeadline = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const deadlineTimer = setTimeout(() => { abortedByDeadline = true; controller.abort(); }, totalTimeoutMs);
  const resetIdle = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { abortedByIdle = true; controller.abort(); }, idleTimeoutMs);
  };
  const onExternalAbort = (): void => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(deadlineTimer);
      throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const watchedFetch: Fetch = async (input, init) => {
    const response = await globalThis.fetch(input, init);
    resetIdle();
    if (!response.body) return response;
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, out) {
        resetIdle();
        out.enqueue(chunk);
      },
    }));
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  };

  const client = anthropicClient(sdk, request.apiKey, request.baseUrl, totalTimeoutMs, watchedFetch);

  let text = '';
  let callStarted = false;
  try {
    resetIdle();
    const stream = client.beta.messages.stream(
      anthropicRequestBody(request.model, request.prompt, request.cachePrefix, request.tools, request.cacheHeads),
      { signal: controller.signal },
    );
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') text += event.delta.text;
      if (event.type === 'content_block_start' && event.content_block.type === 'tool_use') callStarted = true;
    }
    return settleAnthropicReply(await stream.finalMessage(), request.model);
  } catch (err: unknown) {
    if (err instanceof ByokRefusal) throw err;
    if (signal?.aborted) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}aborted`);
    if (abortedByIdle || abortedByDeadline) {
      if (text.trim() && !callStarted) return { content: text.trim(), usage: null, truncated: true };
      throw new Error(abortedByDeadline
        ? `${BYOK_REQUEST_FAILED_PREFIX}still streaming after ${Math.ceil(totalTimeoutMs / 1_000)} seconds — gave up`
        : `${BYOK_REQUEST_FAILED_PREFIX}timed out after ${Math.ceil(idleTimeoutMs / 1_000)} seconds with no output`);
    }
    throw byokFailureFrom(sdk, err, request.retryAfter);
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    clearTimeout(deadlineTimer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
