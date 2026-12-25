import type { ByokInstance } from '../configTypes';
import { sendLog } from '../helpers';
import { meterReported, meterText } from '../tokenMeter';
import { estimateTokens } from '../../shared/tokenEstimate';
import { BYOK_REQUEST_FAILED_PREFIX, ByokFailure, ByokRefusal, ByokToolsUnsupported } from './byokCore';
import type { ByokDialect, ByokNativeReply, ByokPrompt, ByokStreamResult, ByokToolCall, ByokToolSpec, ByokUsage } from './byokCore';
import { isAnthropicApiUrl, listAnthropicModels, streamAnthropicChat } from './byokAnthropic';
import { cacheHintsFor, hasCacheHints } from './byokCacheHints';
import type { CacheHintOptions } from './byokCacheHints';
import { historyFor, isToolsUnsupported, markToolsUnsupported, refusesTools } from './byokToolHistory';
import { openAiToolsParam, wireMessages } from './byokOpenAiTools';
import { byokInstancesForUrl, runOnByokKeys } from './byokKeys';
import type { ByokEndpoint } from './byokKeys';
import { parseRetryAfter, fetchWithByokTimeout, STREAM_TOTAL_TIMEOUT_FACTOR, streamByokChat } from './byokHttp';
import { parseModelIds, openAiStream } from './byokOpenAiReply';

export {
  BYOK_INSTANCE_MISSING_ERROR, BYOK_GROUP_MISSING_ERROR, BYOK_GROUP_EMPTY_ERROR, findByokInstanceByUrl,
  getByokLabel, byokConcurrencyCeiling, byokTargetTakesImages, byokKeySlot, markKeyCooling,
  clearByokCooldowns, orderGroupMembers, byokInstancesForUrl, runOnByokKeys,
} from './byokKeys';
export type { ByokEndpoint, ByokKeyRunOptions } from './byokKeys';
export { parseRetryAfter, fetchWithByokTimeout } from './byokHttp';
export { parseByokUsage, extractCompletionUsage, trailingStreamError } from './byokOpenAiReply';

export {
  BYOK_REFUSED_PREFIX, BYOK_REQUEST_FAILED_PREFIX, ByokFailure, ByokRefusal, ByokToolsUnsupported, refusalOf,
} from './byokCore';
export type {
  ByokChatMessage, ByokDialect, ByokImage, ByokNativeReply, ByokPrompt, ByokToolCall, ByokToolResult, ByokToolSpec,
  ByokUsage,
} from './byokCore';
export const BYOK_CONFIG_INCOMPLETE_PREFIX = 'BYOK configuration incomplete: ';

const RETRYABLE_STATUSES = new Set([408, 409, 425, 429]);

const PERMANENT_SERVER_STATUSES = new Set([501, 505]);

export function isByokRetryable(err: unknown): boolean {
  if (err instanceof ByokRefusal) return false;
  if (!(err instanceof ByokFailure) || err.status === undefined) return true;
  if (PERMANENT_SERVER_STATUSES.has(err.status)) return false;
  const refusedByEndpoint = err.status >= 400 && err.status < 500;
  return refusedByEndpoint ? RETRYABLE_STATUSES.has(err.status) : true;
}

const IMAGE_TOKEN_ESTIMATE = 1_500;

export const BYOK_NO_IMAGE_KEY_ERROR = 'BYOK group has no key that takes images';

export function byokPromptImageCount(prompt: ByokPrompt): number {
  if (typeof prompt === 'string') return 0;
  return prompt.reduce((sum, message) => sum + (message.images?.length ?? 0), 0);
}

export function byokPromptText(prompt: ByokPrompt): string {
  if (typeof prompt === 'string') return prompt;
  return prompt
    .map((message) => [...(message.toolResults ?? []).map((result) => result.content), message.content].join('\n\n'))
    .join('\n\n');
}

function replyText(content: string, toolCalls: readonly ByokToolCall[] | undefined): string {
  if (!toolCalls?.length) return content;
  return [content, ...toolCalls.map((call) => JSON.stringify(call.input))].join('\n');
}

function buildCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function buildModelsUrl(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, '')}/models`;
}

export function assertEndpoint(cfg: ByokEndpoint, needModel: boolean): void {
  const suffix = cfg.label?.trim() ? ` for "${cfg.label.trim()}"` : '';
  if (!cfg.apiKey) throw new Error(`${BYOK_CONFIG_INCOMPLETE_PREFIX}API key is not set${suffix}`);
  if (!cfg.baseUrl) throw new Error(`${BYOK_CONFIG_INCOMPLETE_PREFIX}base URL is not set${suffix}`);
  if (needModel && !cfg.model) throw new Error(`${BYOK_CONFIG_INCOMPLETE_PREFIX}model is not set${suffix}`);
}

const streamOptionsUnsupported = new Set<string>();

function isBadRequestError(err: unknown): boolean {
  return err instanceof ByokFailure && err.status === 400;
}

function logCacheHit(usage: ByokUsage): void {
  if (usage.input <= 0) return;
  const read = usage.cachedInput ?? 0;
  const written = usage.cacheWriteInput ?? 0;
  if (read <= 0 && written <= 0) return;
  const share = Math.round((read / usage.input) * 100);
  const write = written > 0 ? `, ${written} written` : '';
  sendLog(`💾 BYOK prompt cache: ${read} of ${usage.input} input tokens reused (${share}%)${write}`);
}

export type ByokCallOptions = CacheHintOptions & { tools?: readonly ByokToolSpec[] };

function offeredTools(options: ByokCallOptions): readonly ByokToolSpec[] | undefined {
  return options.tools?.length ? options.tools : undefined;
}

const cacheHintsUnsupported = new Set<string>();

function sendAnthropicChat(
  cfg: ByokEndpoint,
  prompt: ByokPrompt,
  idleTimeoutMs: number,
  options: ByokCallOptions,
  signal?: AbortSignal,
): Promise<ByokStreamResult> {
  const model = cfg.model ?? '';
  const tools = offeredTools(options);
  return streamAnthropicChat({
    apiKey: cfg.apiKey,
    baseUrl: cfg.baseUrl,
    model,
    prompt: historyFor(prompt, 'anthropic', model, tools !== undefined),
    cachePrefix: options.cachePrefix === true,
    ...(options.cacheHeads?.length ? { cacheHeads: options.cacheHeads } : {}),
    ...(tools ? { tools } : {}),
    idleTimeoutMs,
    totalTimeoutMs: idleTimeoutMs * STREAM_TOTAL_TIMEOUT_FACTOR,
    signal,
    retryAfter: parseRetryAfter,
  });
}

async function sendOpenAiChat(
  cfg: ByokEndpoint,
  prompt: ByokPrompt,
  idleTimeoutMs: number,
  options: ByokCallOptions,
  signal?: AbortSignal,
): Promise<ByokStreamResult> {
  const url = buildCompletionsUrl(cfg.baseUrl);
  const model = cfg.model ?? '';
  const tools = offeredTools(options);
  if (tools && isToolsUnsupported(url, cfg.model)) {
    throw new ByokToolsUnsupported('it refused them earlier in this session');
  }
  const messages = wireMessages(historyFor(prompt, 'openai', model, tools !== undefined));
  const hints = cacheHintsFor(cfg.baseUrl, cfg.model, options);
  const send = async (includeUsage: boolean, includeHints: boolean): Promise<ByokStreamResult> =>
    streamByokChat(
      url,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${cfg.apiKey}`,
          'Content-Type': 'application/json',
          ...(includeHints ? hints.headers : {}),
        },
        body: JSON.stringify({
          model: cfg.model,
          messages,
          ...(tools ? { tools: openAiToolsParam(tools) } : {}),
          stream: true,
          ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
          ...(includeHints ? hints.body : {}),
        }),
      },
      idleTimeoutMs,
      openAiStream(model),
      signal,
    );

  const wantUsage = !streamOptionsUnsupported.has(url);
  const wantHints = hasCacheHints(hints) && !cacheHintsUnsupported.has(url);
  const sendWithFallbacks = async (): Promise<ByokStreamResult> => {
    try {
      return await send(wantUsage, wantHints);
    } catch (err: unknown) {
      if (signal?.aborted || !isBadRequestError(err) || (tools && refusesTools(err))) throw err;
      if (wantHints) {
        try {
          const result = await send(wantUsage, false);
          cacheHintsUnsupported.add(url);
          sendLog('⚠️ BYOK endpoint rejected the prompt-cache hints — sending without them');
          return result;
        } catch (retryErr: unknown) {
          if (signal?.aborted || !isBadRequestError(retryErr)) throw err;
        }
      }
      if (!wantUsage) throw err;
      let result: ByokStreamResult;
      try {
        result = await send(false, false);
      } catch {
        throw err;
      }
      streamOptionsUnsupported.add(url);
      sendLog('⚠️ BYOK endpoint rejected stream_options — token counts will be estimated for it');
      return result;
    }
  };

  try {
    return await sendWithFallbacks();
  } catch (err: unknown) {
    if (!tools || signal?.aborted || !refusesTools(err)) throw err;
    markToolsUnsupported(url, cfg.model);
    sendLog(`⚠️ BYOK endpoint refused native tool calls for model "${model}" — it is asked in JSON text from now on`);
    throw new ByokToolsUnsupported((err as Error).message.slice(BYOK_REQUEST_FAILED_PREFIX.length));
  }
}

export interface ByokCompletion {
  response: string;
  title: string;
  usage: ByokUsage | null;
  truncated?: boolean;
  toolCalls?: ByokToolCall[];
  native?: ByokNativeReply;
  cutToolCall?: string;
}

export async function callByokChat(
  cfg: ByokEndpoint,
  prompt: ByokPrompt,
  idleTimeoutMs: number,
  signal?: AbortSignal,
  options: ByokCallOptions = {},
): Promise<ByokCompletion> {
  assertEndpoint(cfg, true);
  const result = isAnthropicApiUrl(cfg.baseUrl)
    ? await sendAnthropicChat(cfg, prompt, idleTimeoutMs, options, signal)
    : await sendOpenAiChat(cfg, prompt, idleTimeoutMs, options, signal);

  const toolCalls = result.toolCalls?.length ? result.toolCalls : undefined;
  if (!result.content && !toolCalls && !result.cutToolCall) {
    throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}empty or malformed completion response`);
  }
  if (result.cutToolCall) sendLog(`⚠️ BYOK reply reached the output limit inside a "${result.cutToolCall}" call — its calls are not run`);
  if (result.usage) {
    meterReported(result.usage.input, result.usage.output, result.usage.cachedInput);
    logCacheHit(result.usage);
  } else {
    meterText(byokPromptText(prompt), replyText(result.content, toolCalls));
  }
  return {
    response: result.content,
    title: '',
    usage: result.usage,
    ...(result.truncated ? { truncated: true } : {}),
    ...(toolCalls ? { toolCalls } : {}),
    ...(result.native ? { native: result.native } : {}),
    ...(result.cutToolCall ? { cutToolCall: result.cutToolCall } : {}),
  };
}

export async function listByokModels(cfg: ByokEndpoint, timeoutMs: number): Promise<string[]> {
  assertEndpoint(cfg, false);
  if (isAnthropicApiUrl(cfg.baseUrl)) return listAnthropicModels(cfg.apiKey, cfg.baseUrl, timeoutMs);
  const bodyText = await fetchWithByokTimeout(
    buildModelsUrl(cfg.baseUrl),
    {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${cfg.apiKey}` },
    },
    timeoutMs,
  );
  return parseModelIds(bodyText);
}

export async function runByokCompletion(
  targetUrl: string,
  prompt: ByokPrompt,
  timeoutMs: number,
  signal?: AbortSignal,
  options: ByokCallOptions = {},
): Promise<ByokCompletion> {
  const imageCount = byokPromptImageCount(prompt);
  return runOnByokKeys(targetUrl, (endpoint) => callByokChat(endpoint, prompt, timeoutMs, signal, options), {
    signal,
    estimate: (result) => ({
      input: estimateTokens(byokPromptText(prompt)) + imageCount * IMAGE_TOKEN_ESTIMATE,
      output: estimateTokens(replyText(result.response, result.toolCalls)),
    }),
    ...(imageCount > 0
      ? { accept: (endpoint: ByokEndpoint) => endpoint.takesImages === true, noneAccepted: BYOK_NO_IMAGE_KEY_ERROR }
      : {}),
  });
}

export type ByokNativeTools = { on: true; dialect: ByokDialect | 'mixed' } | { on: false; reason: string };

export function byokNativeTools(targetUrl: string): ByokNativeTools {
  let instances: ByokInstance[];
  try {
    instances = byokInstancesForUrl(targetUrl);
  } catch (err: unknown) {
    return { on: false, reason: err instanceof Error ? err.message : String(err) };
  }
  const dialects = new Set<ByokDialect>();
  for (const instance of instances) {
    if (isAnthropicApiUrl(instance.baseUrl)) {
      dialects.add('anthropic');
      continue;
    }
    if (isToolsUnsupported(buildCompletionsUrl(instance.baseUrl), instance.model)) {
      return { on: false, reason: `"${instance.name}" refused tool calls earlier in this session` };
    }
    dialects.add('openai');
  }
  if (dialects.size > 1) return { on: true, dialect: 'mixed' };
  return { on: true, dialect: dialects.has('anthropic') ? 'anthropic' : 'openai' };
}
