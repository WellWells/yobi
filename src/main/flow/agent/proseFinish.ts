import type { Validation } from './structuredLlm';

export const PROSE_ANSWER_MIN = 200;

export const IMPLICIT_FINISH: unique symbol = Symbol('implicitFinish');

export interface ReplyMeta {
  truncated?: boolean;
}

const TOOL_MARKUP = /^[ \t]*<(?:[\w-]+:)?(?:invoke|function_calls|tool_calls?)\b|^[ \t]*<function=|<｜tool▁calls?▁begin｜>/im;

export function holdsToolMarkup(text: string): boolean {
  return TOOL_MARKUP.test(text);
}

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
  usual: () => Validation<T>;
}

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
