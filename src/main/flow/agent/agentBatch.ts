import { namesToolId } from '../../../shared/agentStepLabel';
import { isByokTargetUrl } from '../../../shared/types';
import { byokConcurrencyCeiling } from '../../providers/byokClient';
import { Semaphore } from '../lanes';
import { CONFIRM_REQUIRED_TOOLS, SUBAGENT_EXCLUDED_SKILLS, validateAgentAction } from './agentTools';
import type { AgentAction, AgentToolScope } from './agentTools';
import { RUN_LEVEL_FIELDS, fieldsBeside, toolWrittenAsAction } from './looseCalls';
import { canonicalArguments, connectorCallFor, connectorHintFor, resolveMcpTool, validateMcpAction } from './mcpTools';
import type { McpAction, McpRuntimeIndex } from './mcpTools';
import { resolveToolContract } from './contractRegistry';
import { readDoing } from './agentDoing';
import { MAX_DELEGATE_BATCH_BYOK, readPlanFields, readStepBudget } from './agentPrompts';
import { readIntent } from './actionGate';
import type { GoalIntent } from './actionGate';
import type { Validation } from './structuredLlm';

export const MAX_BATCH_CALLS = 3;
export { MAX_DELEGATE_BATCH_BYOK };

export type BatchCall = AgentAction | McpAction;

export interface SkippedCall {
  index: number;
  tool: string;
  error: string;
  overLimit?: true;
}

export interface BatchAction {
  thought: string;
  action: 'call_tools';
  calls: BatchCall[];
  skipped?: SkippedCall[];
  plan?: string[];
  planDone?: number[];
  stepsNeeded?: number;
  intent?: GoalIntent;
  doing?: string;
  sequential?: true;
  changes?: boolean[];
}

const ALONE_BUILTINS = new Set<string>(['assess_flow', 'build_flow', 'edit_flow', 'run_flow']);

const CHANGE_BUILTINS = new Set<string>(['draw_image', 'export_file', ...SUBAGENT_EXCLUDED_SKILLS]);

export interface BatchValidationContext {
  scope: AgentToolScope;
  mcpIndex: McpRuntimeIndex | null;
  delegateBatch?: number;
  unattended?: boolean;
}

interface CheckedItem {
  call: BatchCall;
  change: boolean;
  confirmable: boolean;
  target: string | null;
}

export function isDelegateOnly(calls: readonly unknown[]): boolean {
  return calls.length > 0 && calls.every((call) => (
    typeof call === 'object' && call !== null && (call as { tool?: unknown }).tool === 'delegate'
    && typeof (call as { server?: unknown }).server !== 'string'
  ));
}

function delegateWidth(ctx: BatchValidationContext): number {
  return ctx.scope.delegate === true ? Math.max(MAX_BATCH_CALLS, ctx.delegateBatch ?? MAX_BATCH_CALLS) : MAX_BATCH_CALLS;
}

function batchLimit(calls: readonly unknown[], ctx: BatchValidationContext): number {
  return isDelegateOnly(calls) ? delegateWidth(ctx) : MAX_BATCH_CALLS;
}

function itemError<T>(index: number, message: string): Validation<T> {
  return { ok: false, error: `calls[${index}]: ${message}` };
}

const NOT_AN_OBJECT = 'each call must be an object — {"tool", "config"} or {"server", "name", "arguments"}.';

function withoutRunLevel(item: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(item).filter(([key]) => !(RUN_LEVEL_FIELDS as readonly string[]).includes(key)));
}

function toolFieldsBeside(item: Record<string, unknown>): Record<string, unknown> {
  const { memory: _memory, ...beside } = fieldsBeside(item);
  return beside;
}

function validateItem(item: unknown, index: number, ctx: BatchValidationContext): Validation<CheckedItem> {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return itemError(index, NOT_AN_OBJECT);
  const obj = toolWrittenAsAction(item as Record<string, unknown>) ?? item as Record<string, unknown>;
  if (typeof obj.server === 'string') {
    if (!ctx.mcpIndex) return itemError(index, 'this run has no MCP tools, so a call has no "server".');
    const checked = validateMcpAction(withoutRunLevel(obj), ctx.mcpIndex);
    if (!checked.ok) return itemError(index, checked.error);
    const resolved = resolveMcpTool(ctx.mcpIndex, checked.value.server, checked.value.name);
    if (!resolved) return { ok: true, value: { call: checked.value, change: true, confirmable: true, target: null } };
    const contract = resolveToolContract(resolved.serverId, resolved.tool);
    const args = canonicalArguments(resolved.tool, checked.value.arguments);
    if (contract.risk(args) === 'read') return { ok: true, value: { call: checked.value, change: false, confirmable: false, target: null } };
    const key = contract.targetKey?.(args) ?? null;
    return {
      ok: true,
      value: {
        call: checked.value,
        change: true,
        confirmable: ctx.unattended === true || contract.confirm(args) !== 'never',
        target: key === null ? null : `${resolved.serverId}:${key}`,
      },
    };
  }
  const checked = validateAgentAction({ ...toolFieldsBeside(obj), action: 'call_tool', thought: '', tool: obj.tool, config: obj.config, doing: obj.doing }, false, ctx.scope);
  if (!checked.ok) {
    const rerouted = connectorCallFor(ctx.mcpIndex, obj);
    if (rerouted) return validateItem(rerouted, index, ctx);
    return itemError(index, connectorHintFor(ctx.mcpIndex, obj) ?? checked.error);
  }
  const tool = checked.value.tool ?? '';
  if (ALONE_BUILTINS.has(tool)) {
    return itemError(index, `"${tool}" cannot run alongside other calls — send it on its own with "call_tool".`);
  }
  return {
    ok: true,
    value: { call: checked.value, change: CHANGE_BUILTINS.has(tool), confirmable: CONFIRM_REQUIRED_TOOLS.has(tool), target: null },
  };
}

function batchRuleError(checked: CheckedItem, index: number, lastIndex: number, targets: ReadonlySet<string>): string | null {
  if (checked.confirmable && index !== lastIndex) {
    return `calls[${index}]: a call that may ask the user to confirm goes last in "call_tools" — send it again after these.`;
  }
  if (checked.target !== null && targets.has(checked.target)) {
    return `calls[${index}]: an earlier call in this batch changes the same thing — check that change, then send this again if it still applies.`;
  }
  return null;
}

function validateSingle(item: unknown, obj: Record<string, unknown>, ctx: BatchValidationContext): Validation<BatchCall> {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return itemError(0, NOT_AN_OBJECT);
  const call = toolWrittenAsAction(item as Record<string, unknown>) ?? item as Record<string, unknown>;
  const bookkeeping = {
    thought: obj.thought, plan: obj.plan, plan_done: obj.plan_done, steps_needed: obj.steps_needed, intent: obj.intent,
    doing: call.doing ?? obj.doing,
  };
  if (typeof call.server === 'string') {
    if (!ctx.mcpIndex) return itemError(0, 'this run has no MCP tools, so a call has no "server".');
    return validateMcpAction({ ...call, ...bookkeeping }, ctx.mcpIndex);
  }
  const checked = validateAgentAction({ ...toolFieldsBeside(call), ...bookkeeping, action: 'call_tool', tool: call.tool, config: call.config }, false, ctx.scope);
  if (checked.ok) return checked;
  const rerouted = connectorCallFor(ctx.mcpIndex, call);
  if (rerouted && ctx.mcpIndex) return validateMcpAction({ ...rerouted, ...bookkeeping }, ctx.mcpIndex);
  const hint = connectorHintFor(ctx.mcpIndex, call);
  return hint ? { ok: false, error: hint } : checked;
}

function batchDoing(obj: Record<string, unknown>, calls: readonly BatchCall[]): { doing?: string } {
  const written = readDoing(obj, '');
  const line = written.doing ?? '';
  const named = calls.some((call) => namesToolId(line, call.action === 'call_mcp' ? call.name : call.tool ?? ''));
  return named ? {} : written;
}

const SKIPPED_NAME_MAX = 60;

function writtenName(item: unknown): string {
  const obj = typeof item === 'object' && item !== null && !Array.isArray(item) ? item as Record<string, unknown> : {};
  const name = typeof obj.server === 'string'
    ? (typeof obj.name === 'string' && obj.name.trim() ? `mcp:${obj.name.trim()}` : 'call_mcp')
    : typeof obj.tool === 'string' && obj.tool.trim() ? obj.tool.trim() : 'call_tool';
  return name.slice(0, SKIPPED_NAME_MAX);
}

export function validateBatchAction(
  obj: Record<string, unknown>,
  ctx: BatchValidationContext,
): Validation<BatchAction | BatchCall> {
  const thought = typeof obj.thought === 'string' ? obj.thought : '';
  const raw = obj.calls;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: `"call_tools" needs "calls": an array of 2-${MAX_BATCH_CALLS} calls.` };
  }
  if (raw.length === 1) return validateSingle(raw[0], obj, ctx);
  const limit = batchLimit(raw, ctx);
  const wide = delegateWidth(ctx);
  const delegates = limit === MAX_BATCH_CALLS && wide > MAX_BATCH_CALLS ? ` (${wide} when every call is "delegate")` : '';
  const calls: BatchCall[] = [];
  const changes: boolean[] = [];
  const skipped: SkippedCall[] = [];
  const targets = new Set<string>();
  let firstError = '';
  for (const [index, item] of raw.entries()) {
    if (index >= limit) {
      skipped.push({
        index, tool: writtenName(item),
        error: `not run: "call_tools" holds at most ${limit} calls here${delegates} — send it again in your next step.`,
        overLimit: true,
      });
      continue;
    }
    const checked = validateItem(item, index, ctx);
    const ruled = checked.ok ? batchRuleError(checked.value, index, raw.length - 1, targets) : null;
    if (checked.ok && ruled === null) {
      calls.push(checked.value.call);
      changes.push(checked.value.change);
      if (checked.value.target !== null) targets.add(checked.value.target);
      continue;
    }
    const error = checked.ok ? ruled ?? '' : checked.error;
    firstError ||= error;
    skipped.push({ index, tool: writtenName(item), error: `not run: ${error}` });
  }
  if (calls.length === 0) {
    if (raw.length > limit) {
      return { ok: false, error: `"call_tools" takes at most ${limit} calls${delegates} — send the rest in your next step.` };
    }
    return { ok: false, error: firstError };
  }
  return {
    ok: true,
    value: {
      thought, action: 'call_tools', calls, ...(skipped.length > 0 ? { skipped } : {}),
      ...(changes.some(Boolean) ? { sequential: true as const, changes } : {}),
      ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj), ...batchDoing(obj, calls),
    },
  };
}

const LLM_BACKED = new Set<string>(['research', 'llm', 'delegate', 'agoda_reviews']);

export function batchResource(call: BatchCall, mcpIndex: McpRuntimeIndex | null): string {
  if (call.action === 'call_mcp') return `mcp:${mcpIndex?.byHandle.get(call.server)?.serverId ?? call.server}`;
  const tool = call.tool ?? '';
  return LLM_BACKED.has(tool) ? 'llm' : `tool:${tool}`;
}

export function llmConcurrency(providerUrl: string, delegateOnly = false): number {
  if (!isByokTargetUrl(providerUrl)) return 1;
  const widest = delegateOnly ? MAX_DELEGATE_BATCH_BYOK : MAX_BATCH_CALLS;
  return Math.max(1, Math.min(widest, byokConcurrencyCeiling(providerUrl)));
}

export function delegateBatchLimit(providerUrl: string): number {
  if (!isByokTargetUrl(providerUrl)) return MAX_BATCH_CALLS;
  return Math.min(MAX_DELEGATE_BATCH_BYOK, Math.max(MAX_BATCH_CALLS, llmConcurrency(providerUrl, true)));
}

export function subagentShareMs(remainingMs: number, capMs: number, subagents: number, concurrency: number, floorMs: number): number {
  const waves = Math.max(1, Math.ceil(subagents / Math.max(1, concurrency)));
  return Math.max(floorMs, Math.min(capMs, Math.floor(remainingMs / waves)));
}

export async function runScheduled<T>(
  resources: readonly string[],
  limit: (resource: string) => number,
  run: (index: number) => Promise<T>,
): Promise<T[]> {
  const gates = new Map<string, Semaphore>();
  const gateFor = (resource: string): Semaphore => {
    let gate = gates.get(resource);
    if (!gate) {
      gate = new Semaphore(limit(resource));
      gates.set(resource, gate);
    }
    return gate;
  };
  return Promise.all(resources.map((resource, index) => gateFor(resource).runExclusive(() => run(index))));
}
