import { extractJsonFromLlmResponse } from '../../../shared/llmJsonExtract';
import type { ByokToolCall } from '../../providers/byokClient';

export const ALONE_CALLS_ERROR = 'finish, ask_user and deliver must be the only call in a reply.';

const ALONE = new Set(['finish', 'ask_user', 'deliver']);
const BATCHABLE = new Set(['call_tool', 'call_mcp']);

const RUN_LEVEL_FIELDS = ['thought', 'plan', 'plan_done', 'planDone', 'steps_needed', 'stepsNeeded', 'intent'] as const;

export type NativeEnvelope = { ok: true; raw: string } | { ok: false; raw: string; error: string };

function argumentsOf(call: ByokToolCall): Record<string, unknown> | null {
  if (call.invalidArguments === undefined) return call.input;
  const repaired = extractJsonFromLlmResponse(call.invalidArguments);
  return repaired && typeof repaired === 'object' && !Array.isArray(repaired) ? repaired as Record<string, unknown> : null;
}

function withoutAction(input: Record<string, unknown>): Record<string, unknown> {
  const { action: _action, ...rest } = input;
  return rest;
}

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

function callsAsWritten(calls: readonly ByokToolCall[], text: string): string {
  return JSON.stringify({
    ...(text.trim() ? { text: text.trim() } : {}),
    calls: calls.map((call) => ({ action: call.name, ...(argumentsOf(call) ?? { arguments: call.invalidArguments }) })),
  });
}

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
