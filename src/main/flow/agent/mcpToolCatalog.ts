import { isByokTargetUrl } from '../../../shared/types';
import { clipLine } from '../../../shared/textBudget';
import { promptCapFor } from '../../chat/conversationContext';
import { INSTRUCTION_EST, USER_DATA_MARKER } from './agentPrompts';
import { AGENT_HELP_TOOL, OPTS_MARKER } from './agentTools';
import { resolveToolContract } from './contractRegistry';
import { toolNouns } from './mcpToolNouns';
import { riskLabel } from './toolContracts';
import type { McpTool } from '../../mcp/mcpTypes';
import { findMcpServer } from './mcpServerIndex';
import type { McpRuntimeIndex } from './mcpServerIndex';
import { schemaHint } from './mcpArguments';

function toolLabel(tool: McpTool, serverId: string): string {
  return riskLabel(resolveToolContract(serverId, tool).risk({}));
}

const SCRATCH_OVERHEAD = 380;
const SAFETY_MARGIN = 1_200;
const MCP_MIN_BUDGET = 1_000;
const BYOK_CATALOG_BUDGET = 40_000;

export const MCP_SCRATCH_RESERVE_SLOTS = 1;

export function mcpScratchReserveChars(scratchSlots: number, observationLimit: number): number {
  return scratchSlots * (observationLimit + SCRATCH_OVERHEAD);
}

export function mcpCatalogBudgetChars(
  providerUrl: string,
  builtinCatalogLen: number,
  goalLen: number,
  scratchSlots: number,
  observationLimit: number,
  historyLen = 0,
): number {
  if (isByokTargetUrl(providerUrl)) return BYOK_CATALOG_BUDGET;
  const cap = promptCapFor(providerUrl);
  const scratchCost = mcpScratchReserveChars(scratchSlots, observationLimit);
  const budget = cap - INSTRUCTION_EST - builtinCatalogLen - goalLen - historyLen - scratchCost - SAFETY_MARGIN;
  return budget < MCP_MIN_BUDGET ? 0 : budget;
}

function firstSentence(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  const dot = trimmed.indexOf('. ');
  const sentence = dot > 0 ? trimmed.slice(0, dot + 1) : trimmed;
  return sentence.length > 130 ? `${sentence.slice(0, 129)}…` : sentence;
}

const MAX_ARGS_SHOWN = 12;

function argSummary(schema: McpTool['inputSchema']): string {
  const props = schema?.properties;
  if (!props || typeof props !== 'object') return 'none';
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  const keys = Object.keys(props);
  if (keys.length === 0) return 'none';
  const shown = keys.slice(0, MAX_ARGS_SHOWN).map((k) => (required.has(k) ? `${k}*` : k));
  if (keys.length > MAX_ARGS_SHOWN) shown.push('…');
  return shown.join(', ');
}

function renderToolLine(tool: McpTool, serverId: string): string {
  const rw = toolLabel(tool, serverId);
  const desc = firstSentence(tool.description ?? '');
  return `- ${tool.name} (${rw}): ${desc} args: ${argSummary(tool.inputSchema)}`;
}

const BRIEF_DESC_LIMITS = [72, 48, 32] as const;
const BRIEF_ARGS_SHOWN = 4;

function renderBriefToolLine(tool: McpTool, serverId: string, descLimit: number): string {
  const rw = toolLabel(tool, serverId);
  const schema = tool.inputSchema;
  const props = schema?.properties;
  const keyCount = props && typeof props === 'object' ? Object.keys(props).length : 0;
  const required = Array.isArray(schema?.required) ? schema.required : [];
  const shown = required.slice(0, BRIEF_ARGS_SHOWN);
  const args = shown.length > 0 ? ` args: ${shown.map((key) => `${String(key)}*`).join(', ')}` : '';
  const opts = keyCount > shown.length ? ` ${OPTS_MARKER}` : '';
  return `- ${tool.name} (${rw}): ${clipLine(tool.description ?? '', descLimit)}${args}${opts}`;
}

export interface McpCatalogFill {
  text: string;
  includedCount: number;
  omitted: number;
  brief: boolean;
}

interface CatalogBlock {
  serverId: string;
  handle: string;
  header: string;
  lines: string[];
  tools: readonly McpTool[];
  used: number;
  next: number;
}

function tailLine(handle: string, hidden: number): string {
  return `  …and ${hidden} more tool(s) on [${handle}] — call "${AGENT_HELP_TOOL}" with that handle for the full list.`;
}

export const TAIL_LINE_MAX = 160;

function fillCatalog(
  index: McpRuntimeIndex,
  budgetChars: number,
  render: (tool: McpTool, serverId: string) => string,
): Omit<McpCatalogFill, 'brief'> {
  const blocks: CatalogBlock[] = index.handles.map((server) => ({
    serverId: server.serverId,
    handle: server.handle,
    header: `[${server.handle}] ${server.serverName}${server.userData ? ` ${USER_DATA_MARKER}` : ''}:`,
    lines: [],
    tools: server.tools,
    used: 0,
    next: 0,
  }));
  if (blocks.length === 0) return { text: '', includedCount: 0, omitted: 0 };

  const take = (block: CatalogBlock, limit: number): void => {
    while (block.next < block.tools.length) {
      const line = render(block.tools[block.next], block.serverId);
      const cost = line.length + 1 + (block.lines.length === 0 ? block.header.length + 1 : 0);
      if (block.used + cost > limit) return;
      if (block.lines.length === 0) block.lines.push(block.header);
      block.lines.push(line);
      block.used += cost;
      block.next += 1;
    }
  };

  const spent = (): number => blocks.reduce((sum, block) => sum + block.used, 0);
  const share = Math.floor(budgetChars / blocks.length);
  for (const block of blocks) take(block, share);
  for (const block of blocks) take(block, block.used + (budgetChars - spent()));

  const lines = blocks.flatMap((block) => {
    const hidden = block.tools.length - block.next;
    if (hidden === 0) return block.lines;
    return [...block.lines, tailLine(block.handle, hidden)];
  });
  const includedCount = spentTools(blocks);
  const omitted = blocks.reduce((sum, block) => sum + (block.tools.length - block.next), 0);
  return { text: lines.join('\n'), includedCount, omitted };
}

function spentTools(blocks: readonly CatalogBlock[]): number {
  return blocks.reduce((sum, block) => sum + block.next, 0);
}

const SUMMARY_SAMPLE = 4;

function sampleToolNames(tools: readonly McpTool[], count: number): string[] {
  if (tools.length <= count) return tools.map((tool) => tool.name);
  const step = (tools.length - 1) / (count - 1);
  return Array.from({ length: count }, (_unused, index) => tools[Math.round(index * step)].name);
}

export function buildMcpSummary(index: McpRuntimeIndex): string {
  return index.handles.map((server) => {
    const marker = server.userData ? ` ${USER_DATA_MARKER}` : '';
    const names = sampleToolNames(server.tools, SUMMARY_SAMPLE).join(', ');
    const nouns = toolNouns(server.tools, server.serverName);
    const covers = nouns.length > 0 ? `; covers: ${nouns.join(', ')}` : '';
    return `- [${server.handle}] ${server.serverName}${marker} — ${server.tools.length} tools${covers}; e.g. ${names} — call "${AGENT_HELP_TOOL}" with "${server.handle}" for the full list.`;
  }).join('\n');
}

export function buildMcpCatalog(
  index: McpRuntimeIndex,
  budgetChars: number,
): McpCatalogFill {
  const full = fillCatalog(index, budgetChars, renderToolLine);
  if (full.omitted === 0) return { ...full, brief: false };

  let best = full;
  let bestIsBrief = false;
  for (const limit of BRIEF_DESC_LIMITS) {
    const attempt = fillCatalog(index, budgetChars, (tool, serverId) => renderBriefToolLine(tool, serverId, limit));
    if (attempt.includedCount > best.includedCount) {
      best = attempt;
      bestIsBrief = true;
    }
    if (attempt.omitted === 0) break;
  }
  return { ...best, brief: bestIsBrief };
}

export function describeMcpServer(
  index: McpRuntimeIndex,
  handle: string,
  budgetChars: number,
): string | null {
  const server = findMcpServer(index, handle);
  if (!server) return null;
  const single: McpRuntimeIndex = { handles: [server], byHandle: new Map([[server.handle, server]]) };
  const room = Math.max(0, budgetChars - TAIL_LINE_MAX);
  let last = '';
  for (const limit of BRIEF_DESC_LIMITS) {
    const attempt = fillCatalog(single, room, (tool, serverId) => renderBriefToolLine(tool, serverId, limit));
    last = attempt.text;
    if (attempt.omitted === 0) return attempt.text;
  }
  return last;
}

export function describeMcpTool(
  index: McpRuntimeIndex,
  wanted: string,
  serverListBudget = 0,
): string | null {
  const raw = wanted.trim();
  if (!raw) return null;
  const colon = raw.indexOf(':');
  if (colon > 0) {
    const server = findMcpServer(index, raw.slice(0, colon));
    const tool = server?.tools.find((t) => t.name === raw.slice(colon + 1));
    if (server && tool) return `${renderToolLine(tool, server.serverId)}${schemaHint(tool)}`;
  }
  if (serverListBudget > 0 && findMcpServer(index, raw)) {
    return describeMcpServer(index, raw, serverListBudget);
  }
  const matches = index.handles.flatMap((server) => server.tools
    .filter((tool) => tool.name === raw)
    .map((tool) => ({ handle: server.handle, serverId: server.serverId, tool })));
  if (matches.length === 1) return `${renderToolLine(matches[0].tool, matches[0].serverId)}${schemaHint(matches[0].tool)}`;
  if (matches.length > 1) {
    const servers = matches.map((match) => `"${match.handle}:${raw}"`).join(', ');
    return `ERROR: "${raw}" exists on more than one server — ask again as one of: ${servers}.`;
  }
  return null;
}
