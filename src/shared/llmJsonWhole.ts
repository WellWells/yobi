import { escapeStrayBackslashes, scanBalanced, stripTrailingCommas, undoMarkdownCopy } from './llmJsonExtract';
import { escapeInnerQuotes } from './llmJsonInnerQuotes';
import { escapeLiteralBackslashes } from './llmJsonLiteralEscapes';

type Fields = Record<string, unknown>;

const FENCED = /^```(?:json)?\s*([\s\S]*?)\s*```$/i;

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function asObject(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Fields : null;
}

function escapeControls(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString && ch === '\\') {
      out += ch + (text[i + 1] ?? '');
      i++;
      continue;
    }
    if (ch === '"') inString = !inString;
    out += inString && ch < ' ' ? JSON.stringify(ch).slice(1, -1) : ch;
  }
  return out;
}

const SWALLOWED_FIELD = /\\"\s*\\"[\w$-]+\\"\s*:/g;

function swallowed(text: string): number {
  return text.match(SWALLOWED_FIELD)?.length ?? 0;
}

export function repeatsAField(json: string): boolean {
  let at = 0;
  let found = false;
  const skip = (): void => { while (/\s/.test(json[at] ?? '')) at++; };
  const word = (): string => {
    const start = at++;
    while (at < json.length && json[at] !== '"') at += json[at] === '\\' ? 2 : 1;
    return json.slice(start, ++at);
  };
  const members = (seen: Map<string, string>): void => {
    for (skip(); at < json.length && json[at] !== '}'; skip()) {
      if (json[at] === ',') { at++; skip(); }
      const key = String(parsed(word()));
      skip();
      at++;
      skip();
      const start = at;
      value();
      const written = json.slice(start, at);
      found ||= seen.has(key) && seen.get(key) !== written;
      seen.set(key, written);
    }
  };
  function value(): void {
    skip();
    const opens = json[at];
    if (opens === '"') word();
    else if (opens === '{') {
      at++;
      members(new Map());
      at++;
    } else if (opens === '[') {
      at++;
      for (skip(); at < json.length && json[at] !== ']'; skip()) {
        if (json[at] === ',') at++;
        value();
      }
      at++;
    } else while (at < json.length && !/[\s,}\]]/.test(json[at])) at++;
  }
  value();
  return found;
}

function readAsWritten(json: string): Fields | null {
  const clean = stripTrailingCommas(escapeControls(json));
  const value = asObject(parsed(clean));
  return value && !repeatsAField(clean) ? value : null;
}

function formsOf(text: string): string[] {
  const written = escapeStrayBackslashes(escapeLiteralBackslashes(text));
  const quoted = escapeInnerQuotes(written);
  return quoted === written ? [written] : [written, quoted];
}

export function parseWholeObject(text: string): Fields | null {
  const body = text.trim().replace(FENCED, '$1');
  const copied = undoMarkdownCopy(body);
  for (const candidate of copied === null ? [body] : [body, copied]) {
    if (candidate[0] !== '{') return null;
    for (const form of formsOf(candidate)) {
      const value = swallowed(form) > swallowed(candidate) ? null : readAsWritten(form);
      if (value) return value;
    }
  }
  return null;
}

function objectOpening(form: string): string | null {
  const balanced = scanBalanced(form, 0);
  if (balanced !== null) return balanced;
  const last = form.lastIndexOf('}');
  const closed = last > 0 ? `${form.slice(0, last + 1)}}` : '';
  return closed && readAsWritten(closed) ? closed : null;
}

const OBJECT_START = /\{\s*"/;
const MAX_OBJECTS = 8;

function firstCall(body: string, action: string): Fields | null {
  const known = swallowed(body);
  let rest = body;
  for (let i = 0; i < MAX_OBJECTS; i++) {
    const start = rest.search(OBJECT_START);
    if (start === -1) return null;
    let next: string | null = null;
    let read: Fields | null = null;
    let broken = false;
    for (const form of formsOf(rest.slice(start))) {
      const object = objectOpening(form);
      if (object === null) continue;
      next ??= form.slice(object.length);
      read ??= swallowed(object) > known ? null : readAsWritten(object);
      if (read?.action === action) return read;
      if (!read && /"action"\s*:/.test(object)) broken = true;
    }
    if (next === null || (broken && !read)) return null;
    rest = next;
  }
  return null;
}

export function wholeCallIn(raw: string, action: string): Fields | null {
  const text = OBJECT_START.test(raw) ? raw : raw.replace(/[“”]/g, '"');
  const copied = undoMarkdownCopy(text);
  return firstCall(text, action) ?? (copied === null ? null : firstCall(copied, action));
}
