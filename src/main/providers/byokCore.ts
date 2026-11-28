import { compactPreview } from '../../shared/textBudget';

/**
 * What every BYOK wire format shares: the errors a request ends in, the prompt and usage shapes,
 * and the contract a streamed reply is read through. `byokClient.ts` re-exports all of it; the
 * per-format readers (`byokAnthropic.ts`) import it from here so neither imports the other.
 */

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

/**
 * The model or its provider's safety filter declined the request (`finish_reason` content_filter,
 * refusal or safety, a `refusal` text, or Anthropic's `stop_reason: "refusal"`). Never retried:
 * the same request is refused again.
 */
export class ByokRefusal extends ByokFailure {
  constructor(detail: string) {
    super(`${BYOK_REFUSED_PREFIX}${detail}`);
    this.name = 'ByokRefusal';
  }
}

const REFUSAL_FINISH_REASONS = new Set(['content_filter', 'refusal', 'safety']);

/** The refusal a finished reply carries, or null: its refusal text, else the finish reason. */
export function refusalOf(finishReason: string, refusalText: string): ByokRefusal | null {
  const text = refusalText.trim();
  if (text) return new ByokRefusal(text);
  return REFUSAL_FINISH_REASONS.has(finishReason) ? new ByokRefusal(finishReason) : null;
}

/**
 * How endpoints say a request outgrew the model's window (OpenAI / OpenRouter "maximum context
 * length", `context_length_exceeded`; Anthropic "prompt is too long"; Gemini API "input token count
 * … exceeds the maximum"; a 413 "request too large"). Matched lower-cased, on a 400 or 413 only.
 */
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

/** A BYOK request refused because it did not fit the model's window. */
export function isContextOverflowError(err: unknown): boolean {
  // Read by shape (a `ByokFailure` carries it), so the check holds whichever module built the error.
  const status = (err as { status?: unknown } | null)?.status;
  if (status !== 400 && status !== 413) return false;
  const message = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return CONTEXT_OVERFLOW_PHRASES.some((phrase) => message.includes(phrase));
}

/** The `error.message` of an error body (OpenAI and Anthropic both use it), else a preview. */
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
  /** Every input token of the request, cached ones included. */
  input: number;
  output: number;
  /** The part of `input` read back from the provider's prompt cache. */
  cachedInput?: number;
  /** The part of `input` written to the prompt cache (billed above the base input price). */
  cacheWriteInput?: number;
}

/** A picture ready to send: base64 bytes in one of the formats every image-taking preset reads. */
export interface ByokImage {
  mimeType: string;
  data: string;
}

/**
 * A function the model may call natively instead of writing its action as JSON text. `parameters`
 * is its JSON schema. A run sends the same list on every request: it is the head of the cached
 * prefix on both wire formats.
 */
export interface ByokToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** One native call in a reply, whatever wire format it came in. */
export interface ByokToolCall {
  id: string;
  name: string;
  /** The arguments as an object; `{}` when they did not parse (see `invalidArguments`). */
  input: Record<string, unknown>;
  /** The arguments text as received, when it was not a JSON object. */
  invalidArguments?: string;
}

/** What answers one native call in the next user message. Every call id gets one. */
export interface ByokToolResult {
  id: string;
  content: string;
  isError?: boolean;
}

export type ByokDialect = 'anthropic' | 'openai';

/**
 * A reply exactly as the provider sent it: Anthropic's content blocks (thinking and its signature
 * included), or the OpenAI-compatible assistant message (Gemini's `extra_content` thought
 * signature included). Echoed back unchanged, and only to the same wire format and model.
 */
export interface ByokNativeReply {
  dialect: ByokDialect;
  model: string;
  message: unknown;
}

/** One turn of a multi-turn request: what `/agent` sends once a BYOK run has a conversation. */
export interface ByokChatMessage {
  role: 'user' | 'assistant';
  /**
   * The text. On an assistant turn with native calls it is the action written out as JSON, which
   * is also what a request that cannot echo the calls sends instead (`byokToolHistory.ts`).
   */
  content: string;
  /** Pictures sent with a user message; only a key that takes them is ever given one. */
  images?: readonly ByokImage[];
  /** An assistant turn's native calls, in the order the model wrote them. */
  toolCalls?: readonly ByokToolCall[];
  /** An assistant turn's reply as received, for the echo (`ByokNativeReply`). */
  native?: ByokNativeReply;
  /** A user turn's results for the previous turn's calls; they go before `content`. */
  toolResults?: readonly ByokToolResult[];
}

/** A single prompt, or a whole conversation ending in the user's latest message. */
export type ByokPrompt = string | readonly ByokChatMessage[];

export function byokMessages(prompt: ByokPrompt): readonly ByokChatMessage[] {
  return typeof prompt === 'string' ? [{ role: 'user', content: prompt }] : prompt;
}

export interface ByokStreamResult {
  content: string;
  usage: ByokUsage | null;
  /**
   * The stream was cut by its idle or total deadline and `content` is what arrived before: handed on
   * as text, never to be taken as a whole answer (`/agent` rejects it as one, `proseFinish.ts`).
   */
  truncated?: boolean;
  /** The native calls, when the request offered tools and the model called them. */
  toolCalls?: ByokToolCall[];
  /**
   * The reply as received, for the echo: always with `toolCalls`; on an OpenAI-compatible reply
   * without calls only when it carries reasoning the endpoint wants back (DeepSeek's
   * `reasoning_content`, OpenRouter's `reasoning_details`).
   */
  native?: ByokNativeReply;
  /**
   * The reply stopped at an output limit inside a call (`max_tokens`, `length`,
   * `model_context_window_exceeded`): the name of that call. Its arguments may be cut yet still
   * parse, so the calls are dropped — never run — and `/agent` rejects the reply and asks for a
   * shorter one (`toolCallCutReason`). Not an error: the same request would be cut the same way.
   */
  cutToolCall?: string;
}

/**
 * An OpenAI-compatible endpoint answered 400 to a request carrying tools, naming them: it does not
 * take native calls. Remembered (`byokToolHistory.ts`); the caller asks again in JSON-text mode.
 * Never retried, and a group does not hand it to its next key.
 */
export class ByokToolsUnsupported extends ByokFailure {
  constructor(detail: string) {
    super(`${BYOK_REQUEST_FAILED_PREFIX}the endpoint does not take tool calls — ${detail}`, { status: 400 });
    this.name = 'ByokToolsUnsupported';
  }
}

/**
 * A reply cut at an output limit with calls in it (`ByokStreamResult.cutToolCall`): the text the
 * model wrote beside them, and the name of the last call, which is the one that was cut.
 */
export function cutReply(content: string, usage: ByokUsage | null, calls: readonly { name: string }[]): ByokStreamResult {
  return { content, usage, cutToolCall: calls[calls.length - 1]?.name || 'tool' };
}

/** Why a reply cut inside a call is rejected: English, for the model's repair round. */
export function toolCallCutReason(name: string): string {
  const shorter = name === 'finish' ? ' — a shorter "content"' : '';
  return `Your reply reached the output limit inside the "${name}" call, so it was cut off and nothing was run. Call it again with much shorter arguments${shorter}.`;
}

/**
 * How one wire format's reply is read. The transport (timeouts, HTTP errors, cancel) is shared;
 * these say what a line means and when the reply is whole. Any method may throw a `ByokFailure`.
 */
export interface ByokChatStream {
  /** One line of the event stream; `'done'` once the reply says it is finished. */
  consumeLine(line: string): 'done' | undefined;
  /** The finished reply, after the stream ended or said it was done. */
  finish(rawBody: string): ByokStreamResult;
  /** What arrived before an idle or deadline cut, handed on when there is text. */
  partial(): ByokStreamResult;
  /** A reply that came back as one body instead of a stream. */
  whole(bodyText: string): ByokStreamResult;
}
