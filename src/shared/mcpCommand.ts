import {
  BOT_COMMAND_RE,
  BUILTIN_AGENT_COMMAND,
  BUILTIN_CHAT_COMMAND,
  BUILTIN_MODEL_COMMAND,
  BUILTIN_NEW_ALIAS,
  BUILTIN_NEW_COMMAND,
  BUILTIN_RECAP_COMMAND,
} from './types';
import type { McpServerConfig } from './types';
import { IMAGE_ALIASES } from './imageChat';
import { findCatalogEntry } from './mcpCatalog';

export const MCP_COMMAND_ID_PREFIX = '__mcp:';

export function mcpCommandFlowId(serverId: string): string {
  return `${MCP_COMMAND_ID_PREFIX}${serverId}__`;
}

export function parseMcpCommandFlowId(flowId: string): string | null {
  if (!flowId.startsWith(MCP_COMMAND_ID_PREFIX) || !flowId.endsWith('__')) return null;
  const id = flowId.slice(MCP_COMMAND_ID_PREFIX.length, -2);
  return id.length > 0 ? id : null;
}

export function slugifyCommandName(raw: string): string {
  const folded = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!folded) return '';
  const led = /^[a-z]/.test(folded) ? folded : `s_${folded}`;
  return led.slice(0, 32);
}

export function defaultMcpCommandName(server: Pick<McpServerConfig, 'name' | 'url'>): string {
  const entry = findCatalogEntry(server.url);
  return slugifyCommandName(entry ? entry.id : server.name) || 'mcp';
}

export function isValidCommandName(name: string): boolean {
  return BOT_COMMAND_RE.test(name);
}

export function resolveMcpCommandName(server: Pick<McpServerConfig, 'name' | 'url' | 'commandName'>): string {
  const explicit = (server.commandName ?? '').trim();
  if (explicit && isValidCommandName(explicit)) return explicit;
  return defaultMcpCommandName(server);
}

export const CHAT_BUILTIN_COMMAND_NAMES: ReadonlySet<string> = new Set([
  'image', ...IMAGE_ALIASES,
  BUILTIN_NEW_COMMAND, BUILTIN_NEW_ALIAS,
  BUILTIN_MODEL_COMMAND,
  BUILTIN_RECAP_COMMAND,
  BUILTIN_CHAT_COMMAND,
  BUILTIN_AGENT_COMMAND,
]);

export type McpCommandOwner =
  | { kind: 'builtin' }
  | { kind: 'flow'; flowId: string; name: string }
  | { kind: 'connector'; serverId: string; name: string };

export interface McpCommandClash<T> {
  server: T;
  command: string;
  owner: McpCommandOwner;
}

export interface McpCommandAssignment<T> {
  assigned: { server: T; command: string }[];
  clashes: McpCommandClash<T>[];
}

export function reservedCommandOwners(
  flowCommands: readonly { flowId: string; command: string }[],
  flowName: (flowId: string) => string,
): Map<string, McpCommandOwner> {
  const owners = new Map<string, McpCommandOwner>();
  for (const name of CHAT_BUILTIN_COMMAND_NAMES) owners.set(name, { kind: 'builtin' });
  for (const { flowId, command } of flowCommands) {
    if (owners.has(command)) continue;
    owners.set(command, { kind: 'flow', flowId, name: flowName(flowId) });
  }
  return owners;
}

export function assignMcpCommandNames<T extends Pick<McpServerConfig, 'id' | 'name' | 'url' | 'commandName'>>(
  servers: readonly T[],
  reserved: Map<string, McpCommandOwner>,
): McpCommandAssignment<T> {
  const assigned: { server: T; command: string }[] = [];
  const clashes: McpCommandClash<T>[] = [];
  for (const server of servers) {
    const command = resolveMcpCommandName(server);
    if (!isValidCommandName(command)) continue;
    const owner = reserved.get(command);
    if (owner) {
      clashes.push({ server, command, owner });
      continue;
    }
    reserved.set(command, { kind: 'connector', serverId: server.id, name: server.name });
    assigned.push({ server, command });
  }
  return { assigned, clashes };
}
