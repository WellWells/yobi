import { compactPreview } from '../../shared/textBudget';

export const BYOK_REQUEST_FAILED_PREFIX = 'BYOK request failed: ';
export const BYOK_REFUSED_PREFIX = 'BYOK refused: ';

export class ByokFailure extends Error {
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(message: string, options: { status?: number; retryAfterMs?: number } = {}) {
    super(message);
    this.name = 'ByokFailure';
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }
}

export class ByokRefusal extends ByokFailure {
  constructor(detail: string) {
    super(`${BYOK_REFUSED_PREFIX}${detail}`);
    this.name = 'ByokRefusal';
  }
}

const REFUSAL_FINISH_REASONS = new Set(['content_filter', 'refusal', 'safety']);

export function refusalOf(finishReason: string, refusalText: string): ByokRefusal | null {
  const text = refusalText.trim();
  if (text) return new ByokRefusal(text);
  return REFUSAL_FINISH_REASONS.has(finishReason) ? new ByokRefusal(finishReason) : null;
}

const CONTEXT_OVERFLOW_PHRASES = [
  'context length',
  'context_length_exceeded',
  'context window',
  'prompt is too long',
  'too long',
  'too many tokens',
  'token limit',
  'exceeds the maximum',
  'input token count',
  'request too large',
  'too large',
] as const;

export function isContextOverflowError(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  if (status !== 400 && status !== 413) return false;
  const message = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return CONTEXT_OVERFLOW_PHRASES.some((phrase) => message.includes(phrase));
}

export function extractApiErrorDetail(bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: unknown } };
    if (typeof parsed?.error?.message === 'string' && parsed.error.message.trim()) {
      return parsed.error.message.trim();
    }
  } catch {
  }
  return compactPreview(bodyText, 200);
}

export interface ByokUsage {
  input: number;
  output: number;
  cachedInput?: number;
  cacheWriteInput?: number;
}

export interface ByokImage {
  mimeType: string;
  data: string;
}

export interface ByokToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ByokToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  invalidArguments?: string;
}

export interface ByokToolResult {
  id: string;
  content: string;
  isError?: boolean;
}

export type ByokDialect = 'anthropic' | 'openai';

export interface ByokNativeReply {
  dialect: ByokDialect;
  model: string;
  message: unknown;
}

export interface ByokChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: readonly ByokImage[];
  toolCalls?: readonly ByokToolCall[];
  native?: ByokNativeReply;
  toolResults?: readonly ByokToolResult[];
}

export type ByokPrompt = string | readonly ByokChatMessage[];

export function byokMessages(prompt: ByokPrompt): readonly ByokChatMessage[] {
  return typeof prompt === 'string' ? [{ role: 'user', content: prompt }] : prompt;
}

export interface ByokStreamResult {
  content: string;
  usage: ByokUsage | null;
  truncated?: boolean;
  toolCalls?: ByokToolCall[];
  native?: ByokNativeReply;
  cutToolCall?: string;
}

export class ByokToolsUnsupported extends ByokFailure {
  constructor(detail: string) {
    super(`${BYOK_REQUEST_FAILED_PREFIX}the endpoint does not take tool calls — ${detail}`, { status: 400 });
    this.name = 'ByokToolsUnsupported';
  }
}

export function cutReply(content: string, usage: ByokUsage | null, calls: readonly { name: string }[]): ByokStreamResult {
  return { content, usage, cutToolCall: calls[calls.length - 1]?.name || 'tool' };
}

export function toolCallCutReason(name: string): string {
  const shorter = name === 'finish' ? ' — a shorter "content"' : '';
  return `Your reply reached the output limit inside the "${name}" call, so it was cut off and nothing was run. Call it again with much shorter arguments${shorter}.`;
}

export interface ByokChatStream {
  consumeLine(line: string): 'done' | undefined;
  finish(rawBody: string): ByokStreamResult;
  partial(): ByokStreamResult;
  whole(bodyText: string): ByokStreamResult;
}
