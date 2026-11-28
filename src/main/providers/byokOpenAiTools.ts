import { randomUUID } from 'node:crypto';
import { byokMessages } from './byokCore';
import type { ByokNativeReply, ByokPrompt, ByokToolCall, ByokToolSpec } from './byokCore';

/**
 * The OpenAI-compatible `chat/completions` side of native tool calls (OpenAI, Gemini's
 * compatibility layer, OpenRouter, DeepSeek…): the `tools` field, the messages a conversation with
 * calls becomes, and the calls read out of a reply, streamed or whole.
 */

type WirePart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface WireMessage {
  role: string;
  content: string | WirePart[] | null;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

/** The request's `tools`: every function, in the order given (part of the cached prefix). */
export function openAiToolsParam(tools: readonly ByokToolSpec[]): unknown[] {
  return tools.map((tool) => ({
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  }));
}

/**
 * The messages, already fitted to this key (`historyFor`). A message with pictures becomes parts,
 * pictures before the text. An assistant turn with calls is its reply as received; a user turn
 * with results is one `tool` message per call id, then its text as a `user` message when it has
 * any.
 */
export function wireMessages(prompt: ByokPrompt): WireMessage[] {
  return byokMessages(prompt).flatMap((message): WireMessage[] => {
    const { role, content, images } = message;
    // A reply kept as received (its calls, or reasoning to send back) goes back as received.
    if (role === 'assistant' && message.native) {
      return [message.native.message as WireMessage];
    }
    if (message.toolResults?.length) {
      const results: WireMessage[] = message.toolResults.map((result) => ({
        role: 'tool', tool_call_id: result.id, content: result.content,
      }));
      return content.trim() ? [...results, { role, content }] : results;
    }
    if (!images?.length) return [{ role, content }];
    return [{
      role,
      content: [
        ...images.map((image) => ({
          type: 'image_url' as const,
          image_url: { url: `data:${image.mimeType};base64,${image.data}` },
        })),
        { type: 'text' as const, text: content },
      ],
    }];
  });
}

/** Arguments text as an object; anything else is kept as text for the reader to judge. */
export function parseToolArguments(text: string): Pick<ByokToolCall, 'input' | 'invalidArguments'> {
  if (!text.trim()) return { input: {} };
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return { input: parsed as Record<string, unknown> };
  } catch {
  }
  return { input: {}, invalidArguments: text };
}

interface RawCall {
  [key: string]: unknown;
  id?: string;
  type?: string;
  function: { name: string; arguments: string };
}

function readsWhole(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Collects streamed `delta.tool_calls` pieces into whole calls. OpenAI numbers them (`index`) and
 * sends the id and name once, then the arguments in pieces. Gemini's layer tends to send each call
 * whole in one chunk, with an id but no `index`, and only the first of parallel calls carries the
 * thought signature (`extra_content`): every field besides the pieces is kept as received.
 */
export function toolCallCollector(): {
  add(pieces: unknown): void;
  started(): boolean;
  /** The whole calls and the assistant message to echo; `fields` are its message-level fields. */
  calls(text: string, model: string, fields?: Record<string, unknown>): { toolCalls: ByokToolCall[]; native: ByokNativeReply } | null;
} {
  const raw: RawCall[] = [];
  const byIndex = new Map<number, RawCall>();
  const pick = (piece: Record<string, unknown>): RawCall => {
    const index = typeof piece.index === 'number' ? piece.index : undefined;
    const id = typeof piece.id === 'string' && piece.id ? piece.id : undefined;
    if (index !== undefined) {
      const known = byIndex.get(index);
      // Some servers number every parallel call 0, each whole with its own id: a new id under a
      // known index is a new call (the index now points at it), not more of the old one.
      if (known && (id === undefined || known.id === undefined || known.id === id)) return known;
    } else if (id !== undefined) {
      const known = raw.find((call) => call.id === id);
      if (known) return known;
    } else {
      // Neither numbered nor named: more of the last call while its arguments are not yet whole.
      const last = raw[raw.length - 1];
      if (last && !readsWhole(last.function.arguments)) return last;
    }
    const fresh: RawCall = { function: { name: '', arguments: '' } };
    raw.push(fresh);
    if (index !== undefined) byIndex.set(index, fresh);
    return fresh;
  };
  return {
    add(pieces) {
      if (!Array.isArray(pieces)) return;
      for (const piece of pieces) {
        if (!piece || typeof piece !== 'object') continue;
        const fields = piece as Record<string, unknown>;
        const call = pick(fields);
        const fn = fields.function as { name?: unknown; arguments?: unknown } | undefined;
        if (typeof fn?.name === 'string' && !call.function.name) call.function.name = fn.name;
        if (typeof fn?.arguments === 'string') call.function.arguments += fn.arguments;
        else if (fn?.arguments && typeof fn.arguments === 'object') call.function.arguments += JSON.stringify(fn.arguments);
        for (const [key, value] of Object.entries(fields)) {
          if (key === 'index' || key === 'function' || value === undefined || value === null) continue;
          if (key === 'id' && (typeof value !== 'string' || !value || call.id)) continue;
          call[key] = value;
        }
      }
    },
    started() {
      return raw.length > 0;
    },
    calls(text, model, fields = {}) {
      const named = raw.filter((call) => call.function.name);
      if (named.length === 0) return null;
      const batch = randomUUID().slice(0, 8);
      // A call with no id still needs one its result can answer.
      const wire = named.map((call, index) => ({
        ...call,
        id: call.id ?? `call_${batch}_${index + 1}`,
        type: call.type ?? 'function',
      }));
      return {
        toolCalls: wire.map((call) => ({ id: call.id, name: call.function.name, ...parseToolArguments(call.function.arguments) })),
        native: { dialect: 'openai', model, message: { role: 'assistant', content: text || null, ...fields, tool_calls: wire } },
      };
    },
  };
}

/**
 * Reasoning the endpoint wants back on the assistant message: DeepSeek's thinking mode answers 400
 * to a request with `tools` whose earlier assistant turns lack their `reasoning_content` (even
 * turns without a call), and OpenRouter carries Claude's and Gemini's reasoning state in
 * `reasoning_details`. Streamed, the first comes in text pieces and the second in array pieces;
 * pieces of one detail share its `index` and their text fields join.
 */
export function reasoningCollector(): { add(delta: unknown): void; fields(): Record<string, unknown> } {
  let content = '';
  const details: Record<string, unknown>[] = [];
  const addDetail = (piece: Record<string, unknown>): void => {
    const known = typeof piece.index === 'number' ? details.find((detail) => detail.index === piece.index) : undefined;
    if (!known) {
      details.push({ ...piece });
      return;
    }
    for (const [key, value] of Object.entries(piece)) {
      if (value === undefined || value === null) continue;
      const joins = (key === 'text' || key === 'summary' || key === 'data') && typeof value === 'string' && typeof known[key] === 'string';
      known[key] = joins ? `${known[key] as string}${value}` : value;
    }
  };
  return {
    add(delta) {
      if (!delta || typeof delta !== 'object') return;
      const { reasoning_content: text, reasoning_details: pieces } = delta as Record<string, unknown>;
      if (typeof text === 'string') content += text;
      if (!Array.isArray(pieces)) return;
      for (const piece of pieces) {
        if (piece && typeof piece === 'object') addDetail(piece as Record<string, unknown>);
      }
    },
    fields() {
      return {
        ...(content ? { reasoning_content: content } : {}),
        ...(details.length > 0 ? { reasoning_details: details } : {}),
      };
    },
  };
}

/**
 * A reply without calls, kept as received only when it carries reasoning to send back
 * (`reasoningCollector`); any other text reply is echoed as its text.
 */
export function reasoningReply(text: string, model: string, fields: Record<string, unknown>): ByokNativeReply | undefined {
  if (Object.keys(fields).length === 0) return undefined;
  return { dialect: 'openai', model, message: { role: 'assistant', content: text, ...fields } };
}

/**
 * The calls and the message to echo in a whole (non-streamed) completion body: the message as
 * received, its calls given ids where they had none. A message without calls is kept only when it
 * carries reasoning to send back. Null when there is neither.
 */
export function nativeInBody(bodyText: string, model: string): { toolCalls?: ByokToolCall[]; native: ByokNativeReply } | null {
  try {
    const parsed = JSON.parse(bodyText) as { choices?: { message?: unknown }[] };
    const message = parsed?.choices?.[0]?.message;
    if (!message || typeof message !== 'object') return null;
    const { tool_calls: calls, ...rest } = message as Record<string, unknown>;
    const text = typeof rest.content === 'string' ? rest.content.trim() : '';
    if (Array.isArray(calls)) {
      const collector = toolCallCollector();
      collector.add(calls.map((call, index) => ({ index, ...(call as object) })));
      const found = collector.calls(text, model, rest);
      if (found) return found;
    }
    const reasoning = reasoningCollector();
    reasoning.add(rest);
    const native = reasoningReply(text, model, reasoning.fields());
    return native ? { native } : null;
  } catch {
    return null;
  }
}
