import { sendLog } from '../helpers';
import { BYOK_REQUEST_FAILED_PREFIX, ByokFailure, ByokRefusal, cutReply, extractApiErrorDetail, refusalOf } from './byokCore';
import type { ByokChatStream, ByokNativeReply, ByokStreamResult, ByokToolCall, ByokUsage } from './byokCore';
import { nativeInBody, reasoningCollector, reasoningReply, toolCallCollector } from './byokOpenAiTools';

function refusalInBody(bodyText: string): ByokRefusal | null {
  try {
    const parsed = JSON.parse(bodyText) as { choices?: { message?: { refusal?: unknown }; finish_reason?: unknown }[] };
    const choice = parsed?.choices?.[0];
    const text = typeof choice?.message?.refusal === 'string' ? choice.message.refusal : '';
    return refusalOf(typeof choice?.finish_reason === 'string' ? choice.finish_reason : '', text);
  } catch {
    return null;
  }
}

function extractCompletionContent(bodyText: string): string | null {
  try {
    const parsed = JSON.parse(bodyText) as { choices?: { message?: { content?: unknown } }[] };
    const content = parsed?.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content.trim();
  } catch {
  }
  return null;
}

function tokenCount(value: unknown, input: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.min(input, Math.round(value));
}

function promptDetails(usage: Record<string, unknown>): Record<string, unknown> {
  const details = usage.prompt_tokens_details;
  return details && typeof details === 'object' ? details as Record<string, unknown> : {};
}

function readCachedInput(usage: Record<string, unknown>, input: number): number | undefined {
  return tokenCount(promptDetails(usage).cached_tokens ?? usage.cached_tokens, input);
}

function readCacheWriteInput(usage: Record<string, unknown>, input: number): number | undefined {
  const details = promptDetails(usage);
  return tokenCount(details.cache_write_tokens ?? details.cache_creation_input_tokens, input);
}

export function parseByokUsage(raw: unknown): ByokUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const usage = raw as Record<string, unknown>;
  const { prompt_tokens: input, completion_tokens: output } = usage;
  if (typeof input !== 'number' || typeof output !== 'number') return null;
  if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) return null;
  const rounded = Math.round(input);
  const cachedInput = readCachedInput(usage, rounded);
  const cacheWriteInput = readCacheWriteInput(usage, rounded);
  return {
    input: rounded,
    output: Math.round(output),
    ...(cachedInput === undefined ? {} : { cachedInput }),
    ...(cacheWriteInput ? { cacheWriteInput } : {}),
  };
}

export function extractCompletionUsage(bodyText: string): ByokUsage | null {
  try {
    return parseByokUsage((JSON.parse(bodyText) as { usage?: unknown })?.usage);
  } catch {
    return null;
  }
}

export function parseModelIds(bodyText: string): string[] {
  let list: unknown;
  try {
    const parsed = JSON.parse(bodyText) as { data?: unknown; models?: unknown };
    list = Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed?.models) ? parsed.models : null;
  } catch {
    throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}the endpoint did not return a model list`);
  }
  if (!Array.isArray(list)) {
    throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}the endpoint did not return a model list`);
  }
  const ids = new Set<string>();
  for (const item of list) {
    const id = typeof item === 'string'
      ? item
      : (item && typeof item === 'object' ? (item as { id?: unknown }).id : undefined);
    if (typeof id === 'string' && id.trim()) ids.add(id.trim());
  }
  return Array.from(ids).sort((a, b) => a.localeCompare(b));
}

export function trailingStreamError(rawBody: string): ByokFailure | null {
  const rest = rawBody
    .split(/\r?\n/)
    .filter((line) => !/^\s*(data:|:|event:|id:|retry:)/.test(line))
    .join('\n')
    .trim();
  if (!rest.startsWith('{') && !rest.startsWith('[')) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(rest);
  } catch {
    return null;
  }
  const body = (Array.isArray(parsed) ? parsed[0] : parsed) as { error?: { code?: unknown; message?: unknown } } | undefined;
  const error = body?.error;
  if (!error) return null;
  const status = typeof error.code === 'number' ? error.code : undefined;
  const message = typeof error.message === 'string' && error.message.trim() ? error.message.trim() : extractApiErrorDetail(rest);
  return new ByokFailure(
    `${BYOK_REQUEST_FAILED_PREFIX}${status ? `HTTP ${status} — ` : ''}${message}`,
    status ? { status } : {},
  );
}

function finishReasonInBody(bodyText: string): string {
  try {
    const reason = (JSON.parse(bodyText) as { choices?: { finish_reason?: unknown }[] })?.choices?.[0]?.finish_reason;
    return typeof reason === 'string' ? reason : '';
  } catch {
    return '';
  }
}

const CUT_FINISH_REASONS = new Set(['length', 'max_tokens', 'model_context_window_exceeded']);

function settledReply(
  content: string,
  usage: ByokUsage | null,
  found: { toolCalls?: ByokToolCall[]; native: ByokNativeReply } | null,
  finishReason: string,
): ByokStreamResult {
  if (!found) return { content, usage };
  const toolCalls = found.toolCalls ?? [];
  if (toolCalls.length > 0 && CUT_FINISH_REASONS.has(finishReason)) return cutReply(content, usage, toolCalls);
  return { content, usage, ...(toolCalls.length > 0 ? { toolCalls } : {}), native: found.native };
}

export function openAiStream(model: string): ByokChatStream {
  let content = '';
  let finishReason = '';
  let refusalText = '';
  let usage: ByokUsage | null = null;
  let sawDone = false;
  const tools = toolCallCollector();
  const reasoning = reasoningCollector();
  return {
    consumeLine(rawLine) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':')) return undefined;
      if (!line.startsWith('data:')) return undefined;
      const data = line.slice(5).trim();
      if (data === '[DONE]') {
        sawDone = true;
        return 'done';
      }
      let parsed: {
        choices?: { delta?: { content?: unknown; refusal?: unknown; tool_calls?: unknown }; finish_reason?: unknown }[];
        error?: { message?: unknown };
        usage?: unknown;
      };
      try {
        parsed = JSON.parse(data);
      } catch {
        return undefined;
      }
      if (parsed.error) throw new Error(`${BYOK_REQUEST_FAILED_PREFIX}${extractApiErrorDetail(data)}`);
      usage = parseByokUsage(parsed.usage) ?? usage;
      const choice = parsed.choices?.[0];
      const piece = choice?.delta?.content;
      if (typeof piece === 'string') content += piece;
      if (typeof choice?.delta?.refusal === 'string') refusalText += choice.delta.refusal;
      tools.add(choice?.delta?.tool_calls);
      reasoning.add(choice?.delta);
      if (typeof choice?.finish_reason === 'string') finishReason = choice.finish_reason;
      return undefined;
    },
    finish(rawBody) {
      const refused = refusalOf(finishReason, refusalText)
        ?? (content.trim() || tools.started() ? null : refusalInBody(rawBody));
      if (refused) throw refused;
      if (!sawDone && !finishReason) {
        const trailing = trailingStreamError(rawBody);
        if (trailing) throw trailing;
      }
      if ((content.trim() || tools.started()) && !sawDone && !finishReason) {
        sendLog(`⚠️ BYOK stream stopped mid-reply after ${content.length} characters; tail: ${rawBody.slice(-200).replace(/\s+/g, ' ')}`);
        throw new ByokFailure(`${BYOK_REQUEST_FAILED_PREFIX}the reply stopped before it finished`);
      }
      const text = content.trim() || (extractCompletionContent(rawBody) ?? '');
      const fields = reasoning.fields();
      const streamed = tools.started()
        ? tools.calls(content.trim(), model, fields)
        : (() => {
          const native = reasoningReply(content.trim(), model, fields);
          return native ? { native } : null;
        })();
      const found = streamed ?? (content.trim() ? null : nativeInBody(rawBody, model));
      return settledReply(text, usage ?? extractCompletionUsage(rawBody), found, finishReason || finishReasonInBody(rawBody));
    },
    partial() {
      return { content: tools.started() ? '' : content.trim(), usage };
    },
    whole(bodyText) {
      const refused = refusalInBody(bodyText);
      if (refused) throw refused;
      return settledReply(
        extractCompletionContent(bodyText) ?? '',
        extractCompletionUsage(bodyText),
        nativeInBody(bodyText, model),
        finishReasonInBody(bodyText),
      );
    },
  };
}
