import { connectorHoldsUserData, connectorOpensAnyAddress, connectorReadsPrivate, findCatalogEntry } from '../../../shared/mcpCatalog';
import type { McpTool } from '../../mcp/mcpTypes';
import type { ConnectedServerTools } from '../../mcp/mcpRegistry';

export interface McpServerHandle {
  handle: string;
  serverId: string;
  serverName: string;
  userData: boolean;
  privateData: boolean;
  anyAddress: boolean;
  tools: McpTool[];
}

export interface McpRuntimeIndex {
  handles: McpServerHandle[];
  byHandle: Map<string, McpServerHandle>;
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function buildMcpIndex(connected: ConnectedServerTools[]): McpRuntimeIndex {
  const handles: McpServerHandle[] = [];
  const used = new Set<string>();
  for (const server of connected) {
    if (server.tools.length === 0) continue;
    const base = slugify(server.serverName) || findCatalogEntry(server.url ?? '')?.id || 'server';
    let candidate = base;
    let n = 2;
    while (used.has(candidate)) candidate = `${base}-${n++}`;
    used.add(candidate);
    handles.push({
      handle: candidate,
      serverId: server.serverId,
      serverName: server.serverName,
      userData: connectorHoldsUserData(server.url),
      privateData: connectorReadsPrivate(server.serverId, server.url),
      anyAddress: connectorOpensAnyAddress(server.serverId, server.url),
      tools: server.tools,
    });
  }
  return { handles, byHandle: new Map(handles.map((h) => [h.handle, h])) };
}

function foldHandle(value: string): string {
  return value.trim().normalize('NFKC').toLowerCase();
}

export function findMcpServer(index: McpRuntimeIndex, written: string): McpServerHandle | undefined {
  const exact = index.byHandle.get(written);
  if (exact) return exact;
  const folded = foldHandle(written);
  if (!folded) return undefined;
  const matches = index.handles.filter((server) => foldHandle(server.handle) === folded);
  return matches.length === 1 ? matches[0] : undefined;
}

export function subIndex(index: McpRuntimeIndex, keep: (serverId: string) => boolean): McpRuntimeIndex {
  const handles = index.handles.filter((server) => keep(server.serverId));
  return { handles, byHandle: new Map(handles.map((h) => [h.handle, h])) };
}

export function hasMcpTools(index: McpRuntimeIndex): boolean {
  return index.handles.length > 0;
}

export function filterAgentServers(
  connected: readonly ConnectedServerTools[],
  servers: readonly { id: string; agentEnabled?: boolean }[],
): ConnectedServerTools[] {
  const allowed = new Set(servers.filter((s) => s.agentEnabled !== false).map((s) => s.id));
  return connected.filter((entry) => allowed.has(entry.serverId));
}

export function isWriteAutoApproved(
  servers: readonly { id: string; autoApproveWrites?: boolean }[],
  serverId: string,
): boolean {
  return servers.some((s) => s.id === serverId && s.autoApproveWrites === true);
}

export function resolveMcpTool(index: McpRuntimeIndex, server: string, name: string): { serverId: string; tool: McpTool } | undefined {
  const handle = findMcpServer(index, server);
  const tool = handle?.tools.find((t) => t.name === name);
  return handle && tool ? { serverId: handle.serverId, tool } : undefined;
}
