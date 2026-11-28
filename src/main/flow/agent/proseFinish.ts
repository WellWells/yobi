/**
 * A reply that is a written answer but not wrapped in the finish JSON is the run's final answer —
 * the native tool-calling rule: no tool call is the answer. Rejecting it would cost a repair round
 * trip for an answer already written.
 *
 * Opt-in (`askJson`'s `implicitFinish`), and only `/agent`'s turn loop opts in: a flow sort, a memory
 * curation, a skill draft or the closing synthesis still asks again for its JSON.
 *
 * Read by structure, never by wording (the reply is in the user's language): its length, whether
 * it is shaped as JSON or holds tool-call markup, whether the provider cut it short.
 */
import type { Validation } from './structuredLlm';

/** A prose reply at least this long is taken at once; a shorter one only on the last repair. */
export const PROSE_ANSWER_MIN = 200;

/**
 * Marks the finish built from prose. A symbol, so no JSON a model writes can claim it: an implicit
 * finish may have no title and is never held.
 */
export const IMPLICIT_FINISH: unique symbol = Symbol('implicitFinish');

/** What the transport knows about a reply besides its text. */
export interface ReplyMeta {
  /**
   * Partial text, never an answer: a BYOK stream cut by its idle or total deadline, or a web page
   * read while it was still generating (its reader stopped waiting on a stalled answer).
   */
  truncated?: boolean;
}

/**
 * Tool-call markup a model writes as text (Claude's `<invoke name=…>`, `<function_calls>`, the
 * `<tool_call>` and `<function=…>` forms of other models, DeepSeek's `<｜tool▁calls▁begin｜>`): a
 * call it meant to make, not an answer. At the start of any line, not only the reply's: Claude's
 * own tool style puts a sentence ("I'll look that up first.") before the call.
 */
const TOOL_MARKUP = /^[ \t]*<(?:[\w-]+:)?(?:invoke|function_calls|tool_calls?)\b|^[ \t]*<function=|<｜tool▁calls?▁begin｜>/im;

export function holdsToolMarkup(text: string): boolean {
  return TOOL_MARKUP.test(text);
}

/**
 * A reply shaped as JSON rather than written as an answer: an object, an array of objects, strings
 * or arrays, or a ```json fence. Extraction could not use it (it does not parse, or it is a bare
 * array of calls), so it is a broken envelope to repair, never prose. A Markdown link or a `[1]`
 * citation at the start of an answer is not an array.
 */
const JSON_SHAPED = /^(?:\{|\[\s*[[{"\]]|```json[c5]?\s)/i;

function looksLikeJson(text: string): boolean {
  return JSON_SHAPED.test(text);
}

export function isImplicitFinish(json: unknown): boolean {
  return typeof json === 'object' && json !== null && (json as { [IMPLICIT_FINISH]?: unknown })[IMPLICIT_FINISH] === true;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ProseReading<T> {
  validate: (json: unknown) => Validation<T>;
  noJsonError?: (raw: string) => string | undefined;
  /** The verdict the reply gets without this reading: its JSON validated, or the no-JSON rejection. */
  usual: () => Validation<T>;
}

/**
 * One reply read with prose taken as a finish. `json` is what extraction found in it (null for none).
 *
 * - An object with an "action" (or a batch's "calls") is read as usual.
 * - An object with a written "content" but no "action" is a finish that lost its action word.
 * - Any other object is usual when the reply is the JSON itself, and prose when it is an answer
 *   around a JSON example.
 * - Prose is rejected when it is empty, cut short, shaped as JSON (a bare array of calls, an
 *   envelope that does not parse), holds tool-call markup, or speaks of a file a chat site made
 *   (such prose is never an answer). Otherwise it is a finish: at once from
 *   `PROSE_ANSWER_MIN` characters, and on the last repair only when shorter — a short line is as
 *   often a site's canned refusal as an answer.
 */
export function readProseAsFinish<T>(raw: string, json: unknown, meta: ReplyMeta | undefined, reading: ProseReading<T>): Validation<T> {
  if (isPlainObject(json)) {
    if (typeof json.action === 'string' || json.calls !== undefined) return reading.usual();
    if (typeof json.content === 'string' && json.content.trim()) return reading.validate({ ...json, action: 'finish' });
    const head = raw.trim();
    if (head.startsWith('{') || head.startsWith('```')) return reading.usual();
  }
  const text = raw.trim();
  if (!text || meta?.truncated === true || looksLikeJson(text) || holdsToolMarkup(text)) return reading.usual();
  const siteFile = reading.noJsonError?.(raw);
  if (siteFile !== undefined) return { ok: false, error: siteFile };
  const finish = reading.validate({ thought: '', action: 'finish', title: '', content: text, [IMPLICIT_FINISH]: true });
  if (!finish.ok || text.length >= PROSE_ANSWER_MIN) return finish;
  const rejected = reading.usual();
  return rejected.ok ? finish : { ok: false, error: rejected.error, otherwise: finish.value };
}
