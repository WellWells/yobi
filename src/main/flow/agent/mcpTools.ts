import { didYouMean } from '../../../shared/nearestName';
import { readPlanFields, readStepBudget } from './agentPrompts';
import { AGENT_HELP_TOOL } from './agentTools';
import { readIntent } from './actionGate';
import type { GoalIntent } from './actionGate';
import { readDoing } from './agentDoing';
import { withoutUnseen } from './shellApproval';
import type { Validation } from './structuredLlm';
import type { McpToolResult } from '../../mcp/mcpTypes';
import { sendLog } from '../../helpers';
import { fieldsBeside, isNothing } from './looseCalls';
import { resolveToolContract } from './contractRegistry';
import { canonicalArguments, sentArguments, unknownFields, unlistedArguments, validateMcpArguments } from './mcpArguments';
import { findMcpServer } from './mcpServerIndex';
import type { McpRuntimeIndex } from './mcpServerIndex';

export { buildMcpIndex, findMcpServer, subIndex, hasMcpTools, filterAgentServers, isWriteAutoApproved, resolveMcpTool } from './mcpServerIndex';
export type { McpServerHandle, McpRuntimeIndex } from './mcpServerIndex';
export {
  MCP_SCHEMA_HINT_BUDGET, schemaHint, isArgumentError, validateMcpArguments, canonicalArgumentNames,
  canonicalEnumArguments, canonicalBooleanArguments, canonicalArguments, notUsedNote, unlistedArguments,
} from './mcpArguments';
export {
  MCP_SCRATCH_RESERVE_SLOTS, mcpScratchReserveChars, mcpCatalogBudgetChars, TAIL_LINE_MAX, buildMcpSummary,
  buildMcpCatalog, describeMcpServer, describeMcpTool,
} from './mcpToolCatalog';
export type { McpCatalogFill } from './mcpToolCatalog';

export function formatMcpObservation(result: McpToolResult): string {
  const text = result.text || '(empty result)';
  return result.isError ? `ERROR: ${text}` : text;
}

export interface McpAction {
  thought: string;
  action: 'call_mcp';
  server: string;
  name: string;
  arguments: Record<string, unknown>;
  plan?: string[];
  planDone?: number[];
  stepsNeeded?: number;
  intent?: GoalIntent;
  doing?: string;
  confirm?: string;
  unread?: string[];
}

export const MCP_CONFIRM_MAX = 300;

function readConfirm(obj: Record<string, unknown>): { confirm?: string } {
  if (typeof obj.confirm !== 'string') return {};
  const line = withoutUnseen(obj.confirm).replace(/\s+/g, ' ').trim().replace(/^(?:>\s*)+/, '');
  if (!line) return {};
  return { confirm: line.length > MCP_CONFIRM_MAX ? `${line.slice(0, MCP_CONFIRM_MAX - 1)}…` : line };
}

const TOOL_NAMES_IN_ERROR_MAX = 1_200;

function realToolNames(handle: McpRuntimeIndex['handles'][number]): string {
  const shown: string[] = [];
  let length = 0;
  for (const tool of handle.tools) {
    if (length + tool.name.length + 2 > TOOL_NAMES_IN_ERROR_MAX) break;
    shown.push(tool.name);
    length += tool.name.length + 2;
  }
  const hidden = handle.tools.length - shown.length;
  const more = hidden > 0 ? ` …and ${hidden} more — call "${AGENT_HELP_TOOL}" with "${handle.handle}" for the full list` : '';
  return ` Its tools: ${shown.join(', ')}${more}.`;
}

export function connectorHintFor(index: McpRuntimeIndex | null, call: Record<string, unknown>): string | undefined {
  return call.typed === true ? undefined : connectorNamedAsTool(index, call.tool);
}

export function connectorNamedAsTool(index: McpRuntimeIndex | null, tool: unknown): string | undefined {
  if (!index || typeof tool !== 'string') return undefined;
  const written = tool.trim().replace(/^mcp:/i, '');
  if (!written) return undefined;
  const handle = findMcpServer(index, written);
  if (handle) {
    return `"${written}" is a connector, not a tool. Call it with "server": "${handle.handle}" and "name" set to one of its tools, with "arguments".${realToolNames(handle)}`;
  }
  const owners = index.handles.filter((h) => h.tools.some((t) => t.name === written));
  if (owners.length !== 1) return undefined;
  return `"${written}" is a tool on connector "${owners[0].handle}". Call it with "server": "${owners[0].handle}", "name": "${written}" and "arguments".`;
}

export function connectorCallFor(index: McpRuntimeIndex | null, call: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!index || call.typed === true || typeof call.tool !== 'string') return undefined;
  const written = call.tool.trim().replace(/^mcp:/i, '');
  if (!written) return undefined;
  const handle = findMcpServer(index, written);
  const owners = handle ? [] : index.handles.filter((h) => h.tools.some((t) => t.name === written));
  const target = handle
    ? handle.tools.length === 1 ? { server: handle.handle, name: handle.tools[0].name } : undefined
    : owners.length === 1 ? { server: owners[0].handle, name: written } : undefined;
  if (!target) return undefined;
  const { tool: _tool, config, ...rest } = call;
  const args = isNothing(rest.arguments) ? { arguments: config } : { config };
  return { ...rest, action: 'call_mcp', ...target, ...args };
}

export function validateMcpAction(obj: Record<string, unknown>, index: McpRuntimeIndex): Validation<McpAction> {
  const thought = typeof obj.thought === 'string' ? obj.thought : '';
  const server = typeof obj.server === 'string' ? obj.server.trim() : '';
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';

  const handle = findMcpServer(index, server);
  if (!handle) {
    return { ok: false, error: `"server" must be one of: ${index.handles.map((h) => `"${h.handle}"`).join(', ')}. Got "${server}".` };
  }
  const tool = handle.tools.find((candidate) => candidate.name === name);
  if (!tool) {
    return { ok: false, error: `"name" must be a tool on server "${handle.handle}". Got "${name}".${realToolNames(handle)}${didYouMean(name, handle.tools.map((candidate) => candidate.name))}` };
  }
  const sent = sentArguments(tool, obj);
  if (!sent.ok) return sent;
  const { args, from, unread } = sent.value;
  if (from) sendLog(`🧭 [Agent] mcp:${name}: arguments taken from ${from}`);
  else if (Object.keys(args).length === 0 && !validateMcpArguments(tool, args).ok) {
    sendLog(`🧭 [Agent] mcp:${name}: called without its arguments (other fields sent: ${Object.keys(fieldsBeside(obj)).join(', ') || 'none'})`);
  }
  const asSent = canonicalArguments(tool, args);
  const strange = [...unlistedArguments(tool, asSent), ...(unread ?? [])];
  const namesSome = Object.keys(tool.inputSchema?.properties ?? {}).length > 0;
  if (strange.length > 0 && namesSome && resolveToolContract(handle.serverId, tool).risk(asSent) !== 'read') {
    return { ok: false, error: `Nothing was run. ${unknownFields(tool, strange)} Send the call again with only what it takes.` };
  }
  return {
    ok: true,
    value: {
      thought, action: 'call_mcp', server: handle.handle, name, arguments: args, ...(unread ? { unread } : {}),
      ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj), ...readConfirm(obj), ...readDoing(obj, name),
    },
  };
}
