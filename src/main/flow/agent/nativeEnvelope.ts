import { extractJsonFromLlmResponse } from '../../../shared/llmJsonExtract';
import type { ByokToolCall } from '../../providers/byokClient';

/**
 * Native tool calls read back as the JSON action a reply would have written as text, so one reader
 * (`jsonReader` → `validateDecision`), one rejection log and one `raw` serve both forms:
 *
 * - one call → `{"action": <name>, ...its arguments}`;
 * - several calls, all `call_tool`/`call_mcp` → one `call_tools` whose items are the calls, the
 *   run-level fields (thought, plan…) taken from the first call that has each;
 * - several calls with `finish`, `ask_user` or `deliver` among them → rejected: those end the turn
 *   and must be the only call.
 *
 * Text written alongside the calls is not an answer; it fills `thought` when no call gave one.
 */

export const ALONE_CALLS_ERROR = 'finish, ask_user and deliver must be the only call in a reply.';

const ALONE = new Set(['finish', 'ask_user', 'deliver']);
const BATCHABLE = new Set(['call_tool', 'call_mcp']);

/** Fields that belong to the reply, not to one call; a batch carries them once. */
const RUN_LEVEL_FIELDS = ['thought', 'plan', 'plan_done', 'planDone', 'steps_needed', 'stepsNeeded', 'intent'] as const;

export type NativeEnvelope = { ok: true; raw: string } | { ok: false; raw: string; error: string };

function argumentsOf(call: ByokToolCall): Record<string, unknown> | null {
  if (call.invalidArguments === undefined) return call.input;
  // Dirty JSON from a model is repaired the way a text reply's is.
  const repaired = extractJsonFromLlmResponse(call.invalidArguments);
  return repaired && typeof repaired === 'object' && !Array.isArray(repaired) ? repaired as Record<string, unknown> : null;
}

function withoutAction(input: Record<string, unknown>): Record<string, unknown> {
  const { action: _action, ...rest } = input;
  return rest;
}

/** A `call_mcp` names its tool `name` in the JSON form; the function may call it `tool`. */
function mcpNamed(name: string, input: Record<string, unknown>): Record<string, unknown> {
  if (name !== 'call_mcp' || typeof input.name === 'string' || typeof input.tool !== 'string') return input;
  const { tool, ...rest } = input;
  return { ...rest, name: tool };
}

function thoughtFrom(text: string, fields: Record<string, unknown>): Record<string, unknown> {
  const note = text.trim();
  return typeof fields.thought === 'string' && fields.thought.trim() ? {} : note ? { thought: note } : {};
}

function batchItem(name: string, input: Record<string, unknown>): Record<string, unknown> {
  const item: Record<string, unknown> = { ...mcpNamed(name, withoutAction(input)) };
  for (const field of RUN_LEVEL_FIELDS) delete item[field];
  return item;
}

function runLevelFields(inputs: readonly Record<string, unknown>[]): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const field of RUN_LEVEL_FIELDS) {
    const holder = inputs.find((input) => input[field] !== undefined);
    if (holder) fields[field] = holder[field];
  }
  return fields;
}

/** Every call as written, for the rejection log. */
function callsAsWritten(calls: readonly ByokToolCall[], text: string): string {
  return JSON.stringify({
    ...(text.trim() ? { text: text.trim() } : {}),
    calls: calls.map((call) => ({ action: call.name, ...(argumentsOf(call) ?? { arguments: call.invalidArguments }) })),
  });
}

/** A reply's native calls (and the text beside them) as the JSON action it stands for. */
export function envelopeFromCalls(calls: readonly ByokToolCall[], text: string): NativeEnvelope {
  const inputs: Record<string, unknown>[] = [];
  for (const call of calls) {
    const input = argumentsOf(call);
    if (!input) {
      return { ok: false, raw: callsAsWritten(calls, text), error: `The arguments of "${call.name}" are not a JSON object.` };
    }
    inputs.push(input);
  }
  if (calls.length === 1) {
    const fields = mcpNamed(calls[0].name, withoutAction(inputs[0]));
    return { ok: true, raw: JSON.stringify({ action: calls[0].name, ...thoughtFrom(text, fields), ...fields }) };
  }
  if (calls.some((call) => ALONE.has(call.name))) {
    return { ok: false, raw: callsAsWritten(calls, text), error: ALONE_CALLS_ERROR };
  }
  const unknown = calls.find((call) => !BATCHABLE.has(call.name));
  if (unknown) {
    return { ok: false, raw: callsAsWritten(calls, text), error: `"${unknown.name}" is not one of the functions provided.` };
  }
  const shared = runLevelFields(inputs);
  return {
    ok: true,
    raw: JSON.stringify({
      action: 'call_tools',
      ...thoughtFrom(text, shared),
      ...shared,
      calls: calls.map((call, index) => batchItem(call.name, inputs[index])),
    }),
  };
}
