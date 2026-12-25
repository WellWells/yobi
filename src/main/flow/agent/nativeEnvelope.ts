import { actionDef } from '../../../shared/actions';
import { extractJsonFromLlmResponse } from '../../../shared/llmJsonExtract';
import { parseWholeObject } from '../../../shared/llmJsonWhole';
import type { ByokToolCall } from '../../providers/byokClient';
import { RUN_LEVEL_FIELDS, asFields, toolWrittenAsAction } from './looseCalls';

export const ALONE_CALLS_ERROR = 'finish, ask_user and deliver must be the only call in a reply.';

const ALONE = new Set(['finish', 'ask_user', 'deliver']);
const BATCHABLE = new Set(['call_tool', 'call_mcp']);

export type NativeEnvelope = { ok: true; raw: string } | { ok: false; raw: string; error: string };

function argumentsOf(call: ByokToolCall): Record<string, unknown> | null {
  if (call.invalidArguments === undefined) return call.input;
  return ALONE.has(call.name) ? asFields(extractJsonFromLlmResponse(call.invalidArguments)) : parseWholeObject(call.invalidArguments);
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

function asEnvelopeCall(name: string, input: Record<string, unknown>): { name: string; input: Record<string, unknown> } {
  const written = toolWrittenAsAction({ ...input, action: name });
  if (!written) return { name, input };
  return { name: 'call_tool', input: { ...withoutAction(written), ...(actionDef(name) ? { typed: true } : {}) } };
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
      return { ok: false, raw: callsAsWritten(calls, text), error: `The arguments of "${call.name}" are not one whole JSON object: cut off, broken, more than one, or one field with two values. Nothing was run. Send the whole call again.` };
    }
    inputs.push(input);
  }
  const read = calls.map((call, index) => asEnvelopeCall(call.name, inputs[index]));
  if (read.length === 1) {
    const fields = mcpNamed(read[0].name, withoutAction(read[0].input));
    return { ok: true, raw: JSON.stringify({ action: read[0].name, ...thoughtFrom(text, fields), ...fields }) };
  }
  if (calls.some((call) => ALONE.has(call.name))) {
    return { ok: false, raw: callsAsWritten(calls, text), error: ALONE_CALLS_ERROR };
  }
  const unknown = calls.find((_call, index) => !BATCHABLE.has(read[index].name));
  if (unknown) {
    return { ok: false, raw: callsAsWritten(calls, text), error: `"${unknown.name}" is not one of the functions provided.` };
  }
  const shared = runLevelFields(read.map((call) => call.input));
  return {
    ok: true,
    raw: JSON.stringify({
      action: 'call_tools',
      ...thoughtFrom(text, shared),
      ...shared,
      calls: read.map((call) => batchItem(call.name, call.input)),
    }),
  };
}
