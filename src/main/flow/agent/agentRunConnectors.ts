import { AGENT_HELP_TOOL, AgentScopeError, isHelpTool, OPTS_MARKER } from './agentTools';
import type { AgentRunOptions } from './agentRunTypes';
import { sendLog } from '../../helpers';
import { getMcpRegistry } from '../../mcp';
import type { ConnectedServerTools } from '../../mcp/mcpRegistry';
import { resolveToolContract } from './contractRegistry';
import { connectServersForRun } from './mcpConnectOnUse';
import { buildMcpCatalog, buildMcpIndex, buildMcpSummary, findMcpServer, hasMcpTools, subIndex } from './mcpTools';
import type { McpRuntimeIndex } from './mcpTools';

const MCP_SUMMARY_THRESHOLD = 20;
const OTHER_SERVERS_HEADING = `Also connected (not named; open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`;
const LEAD_OTHER_SERVERS_HEADING = `Also connected (open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`;

export function connectorToolCalled(label: string, config: Record<string, string>): string | undefined {
  if (!label.startsWith('mcp:') || !config.server) return undefined;
  return `${config.server}:${label.slice('mcp:'.length)}`;
}

export function connectorWorkedWith(index: McpRuntimeIndex, label: string, config: Record<string, string>): string | undefined {
  if (label.startsWith('mcp:')) return findMcpServer(index, config.server ?? '')?.serverId;
  if (!isHelpTool(label)) return undefined;
  const wanted = (config.tool ?? '').trim();
  const colon = wanted.indexOf(':');
  return findMcpServer(index, colon > 0 ? wanted.slice(0, colon) : wanted)?.serverId;
}

export function leftToUser(index: McpRuntimeIndex, label: string, config: Record<string, string>): boolean {
  if (!label.startsWith('mcp:')) return false;
  const server = findMcpServer(index, config.server ?? '');
  const tool = server?.tools.find(({ name }) => name === label.slice('mcp:'.length));
  return server !== undefined && tool !== undefined && resolveToolContract(server.serverId, tool).userFinishes !== undefined;
}

export function splitMcpIndex(
  index: McpRuntimeIndex,
  named: readonly string[] | undefined,
  leadServerIds: readonly string[] | undefined,
  summarising: boolean,
): { shown: McpRuntimeIndex; others: McpRuntimeIndex | null; focus: 'named' | 'lead' | null } {
  if (named?.length) {
    return { shown: subIndex(index, (id) => named.includes(id)), others: subIndex(index, (id) => !named.includes(id)), focus: 'named' };
  }
  const lead = (leadServerIds ?? []).filter((id) => index.handles.some((server) => server.serverId === id));
  if (!summarising || lead.length === 0) return { shown: index, others: null, focus: null };
  return { shown: subIndex(index, (id) => lead.includes(id)), others: subIndex(index, (id) => !lead.includes(id)), focus: 'lead' };
}

export async function connectForRun(options: AgentRunOptions, readOnly: boolean): Promise<void> {
  const mcpRegistry = getMcpRegistry();
  if (!mcpRegistry || options.noConnectors === true || readOnly) return;
  await connectServersForRun(mcpRegistry, {
    ...(options.mcpServerIds?.length ? { declared: options.mcpServerIds } : {}),
    ...(options.allowedMcpServerIds ? { allowed: options.allowedMcpServerIds } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    onConnecting: (servers) => options.onProgress?.({ stage: 'connecting', servers }),
  });
}

export function reachConnectors(options: AgentRunOptions, readOnly: boolean) {
  const mcpRegistry = getMcpRegistry();
  const scopedIds = options.mcpServerIds;
  const noConnectors = options.noConnectors === true;
  const allowedIds = options.allowedMcpServerIds;
  const deniedIds = options.deniedMcpServerIds;
  const changesRefused = (serverId: string): boolean => options.unattended === true
    && !(options.connectorApproval && (!options.connectorApprovalServers || options.connectorApprovalServers.includes(serverId)));
  const readsOnly = (server: ConnectedServerTools): ConnectedServerTools => (
    { ...server, tools: server.tools.filter((tool) => resolveToolContract(server.serverId, tool).risk({}) === 'read') }
  );
  const reachable = (noConnectors ? [] : mcpRegistry?.getAgentTools() ?? [])
    .filter((server) => !allowedIds || allowedIds.includes(server.serverId))
    .filter((server) => !deniedIds?.includes(server.serverId));
  const mcpServers = reachable.map((server) => (readOnly || changesRefused(server.serverId) ? readsOnly(server) : server));
  const readOnlyConnectors = readOnly ? [] : reachable
    .filter((server, index) => mcpServers[index].tools.length < server.tools.length)
    .map((server) => server.serverName);
  if (readOnlyConnectors.length > 0) {
    sendLog(`🔒 [Agent] change tools left out — this chat cannot approve them: ${readOnlyConnectors.join(', ')}`);
  }
  const mcpIndex = buildMcpIndex(mcpServers);
  const mcpCandidate = mcpRegistry !== null && hasMcpTools(mcpIndex);
  const declared = (scopedIds?.length ?? 0) > 0;
  const mcpToolTotal = mcpIndex.handles.reduce((sum, server) => sum + server.tools.length, 0);
  const manyTools = mcpCandidate && mcpToolTotal > MCP_SUMMARY_THRESHOLD;
  const { shown: shownIndex, others: otherIndex, focus } = splitMcpIndex(mcpIndex, scopedIds, options.leadMcpServerIds, manyTools);
  const userDataSources = mcpIndex.handles.some((server) => server.userData);
  if (declared && (!mcpCandidate || !hasMcpTools(shownIndex))) {
    throw new AgentScopeError('not-connected');
  }
  const grants: Pick<AgentRunOptions, 'mcpServerIds' | 'noConnectors' | 'allowedMcpServerIds' | 'deniedMcpServerIds'> = {
    ...(scopedIds ? { mcpServerIds: scopedIds } : {}),
    ...(noConnectors ? { noConnectors } : {}),
    ...(allowedIds ? { allowedMcpServerIds: allowedIds } : {}),
    ...(deniedIds ? { deniedMcpServerIds: deniedIds } : {}),
  };
  return {
    grants, mcpRegistry, mcpIndex, mcpCandidate, declared, mcpToolTotal, manyTools, shownIndex, otherIndex, focus, userDataSources,
    readOnlyConnectors, changesRefused,
  };
}

type RunConnectors = ReturnType<typeof reachConnectors>;

interface McpSectionInput {
  mcpBudget: number;
  notes: string;
  catalog: string;
  providerLabel: string;
}

export function catalogWithConnectors(connectors: RunConnectors, { mcpBudget, notes, catalog, providerLabel }: McpSectionInput) {
  const { mcpIndex, mcpCandidate, declared, mcpToolTotal, manyTools, shownIndex, otherIndex, focus } = connectors;
  const mcpHeading = declared
    ? 'MCP TOOLS — the user connected these servers for this conversation, so prefer one of them when it fits the request; if none fits, use your other tools. Call with "call_mcp":'
    : 'MCP TOOLS (external tools from your connected servers; call with "call_mcp"):';
  const mcpBriefFooter = `A line marked ${OPTS_MARKER} lists only its REQUIRED arguments; call "${AGENT_HELP_TOOL}" with "<server>:<tool>" for that tool's full entry and input schema.`;
  const leadRoom = mcpBudget - (mcpHeading.length + mcpBriefFooter.length + 2);
  const leadListing = focus === 'lead' && leadRoom > 0 ? buildMcpCatalog(shownIndex, leadRoom) : null;
  const leadRest = focus === 'lead' && otherIndex && hasMcpTools(otherIndex) ? buildMcpSummary(otherIndex) : '';
  const leadFits = leadListing !== null && leadListing.includedCount > 0 && leadListing.omitted === 0
    && leadRoom - leadListing.text.length - (leadRest ? LEAD_OTHER_SERVERS_HEADING.length + 2 + leadRest.length : 0) >= 0;
  if (focus === 'lead') {
    sendLog(leadFits
      ? `🗂️ [Agent] subagent: ${shownIndex.handles.length} connector(s) its lead used, listed in full`
      : '⚠️ [Agent] subagent: the connector(s) its lead used do not fit in full — summarising every connector');
  }
  const listIndex = focus === 'lead' && !leadFits ? mcpIndex : shownIndex;
  const restIndex = focus === 'lead' && !leadFits ? null : otherIndex;
  const restHeading = focus === 'lead' ? LEAD_OTHER_SERVERS_HEADING : OTHER_SERVERS_HEADING;
  const summarise = manyTools && focus !== 'named' && !leadFits;
  const mcpSectionHeading = summarise
    ? `MCP TOOLS (your connected servers — open one with "${AGENT_HELP_TOOL}", then call with "call_mcp"):`
    : mcpHeading;
  const mcpSectionFooter = summarise ? '' : mcpBriefFooter;
  const mcpOverhead = mcpSectionHeading.length + mcpSectionFooter.length + 2 + (notes ? notes.length + 1 : 0);
  const summaryText = summarise ? buildMcpSummary(mcpIndex) : '';
  const mcpSection = summarise
    ? mcpBudget > mcpOverhead + summaryText.length
      ? { text: summaryText, includedCount: mcpToolTotal, omitted: 0, brief: false }
      : { text: '', includedCount: 0, omitted: 0, brief: false }
    : mcpBudget > mcpOverhead
      ? buildMcpCatalog(listIndex, mcpBudget - mcpOverhead)
      : { text: '', includedCount: 0, omitted: 0, brief: false };
  const mcpEnabled = mcpSection.includedCount > 0;
  const otherSummary = restIndex && hasMcpTools(restIndex) ? buildMcpSummary(restIndex) : '';
  const otherRoom = mcpBudget - mcpOverhead - mcpSection.text.length - restHeading.length - 2;
  const otherSection = mcpEnabled && otherSummary && otherRoom >= otherSummary.length
    ? [restHeading, otherSummary]
    : [];
  if (otherSummary && otherSection.length === 0) {
    sendLog(`⚠️ [Agent] ${restIndex?.handles.length ?? 0} other connector(s) left out — ${providerLabel}'s input limit fits only the named one(s)`);
  }
  if (summarise && mcpEnabled) {
    sendLog(`🗂️ [Agent] ${mcpIndex.handles.length} connector(s) summarised — ${mcpToolTotal} tool(s) behind "${AGENT_HELP_TOOL}"`);
  }
  if (mcpCandidate && !mcpEnabled) {
    const total = mcpIndex.handles.reduce((sum, server) => sum + server.tools.length, 0);
    sendLog(`⚠️ [Agent] ${total} MCP tool(s) hidden — ${providerLabel}'s input limit leaves no room for the catalog`);
  } else if (mcpEnabled && mcpSection.omitted > 0) {
    sendLog(`⚠️ [Agent] ${mcpSection.omitted} MCP tool(s) omitted — ${providerLabel}'s input limit fits only ${mcpSection.includedCount}`);
  }
  if (!mcpEnabled && declared) throw new AgentScopeError('no-room');
  const catalogForPrompt = mcpEnabled
    ? [
        catalog,
        '',
        mcpSectionHeading,
        mcpSection.text,
        ...(mcpSection.brief ? [mcpSectionFooter] : []),
        ...otherSection,
        ...(notes ? [notes] : []),
      ].join('\n')
    : catalog;
  return { mcpEnabled, catalogForPrompt, summarised: summarise && mcpEnabled };
}
