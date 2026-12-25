import { findBuiltinConnector } from '../../../../../../shared/builtinConnectors';
import { findCatalogEntry, MCP_CATALOG, normalizeMcpUrl } from '../../../../../../shared/mcpCatalog';
import type { McpCatalogCategory, McpCatalogEntry } from '../../../../../../shared/mcpCatalog';
import type { McpServerView } from '../../../../../../shared/types';
import { isOffered } from '../../../../../../shared/untried';

export interface ConnectorTile {
  key: string;
  entry?: McpCatalogEntry;
  server?: McpServerView;
  name: string;
  description: string;
  category?: McpCatalogCategory;
  haystack: string;
}

export function connectorCardDetail(server: McpServerView | undefined, description: string): string {
  if (!server?.error || server.status === 'connected' || server.status === 'needs_auth') return description;
  return server.error;
}

export function buildTiles(servers: readonly McpServerView[], t: (key: string) => string, showsUntried = false): ConnectorTile[] {
  const byUrl = new Map(servers.map((server) => [normalizeMcpUrl(server.url), server]));
  const tiles: ConnectorTile[] = [];

  for (const entry of MCP_CATALOG) {
    const server = byUrl.get(normalizeMcpUrl(entry.url));
    if (!server && !isOffered(entry.id, showsUntried)) continue;
    const name = server?.name ?? entry.name;
    const description = t(`settings.mcp.catalog.${entry.id}.desc`);
    tiles.push({
      key: entry.id,
      entry,
      ...(server ? { server } : {}),
      name,
      description,
      category: entry.category,
      haystack: `${name} ${entry.name} ${description} ${entry.url}`.toLowerCase(),
    });
  }

  for (const server of servers) {
    if (findBuiltinConnector(server.id)) continue;
    if (findCatalogEntry(server.url)) continue;
    tiles.push({
      key: server.id,
      server,
      name: server.name,
      description: server.url,
      haystack: `${server.name} ${server.url}`.toLowerCase(),
    });
  }

  return tiles;
}

export function builtinTile(
  id: string,
  servers: readonly McpServerView[],
  name: string,
  description: string,
): ConnectorTile {
  const server = servers.find((s) => s.id === id);
  return {
    key: id,
    ...(server ? { server } : {}),
    name,
    description,
    haystack: `${name} ${description}`.toLowerCase(),
  };
}

export function matchesFilter(tile: ConnectorTile, filter: string): boolean {
  if (filter === 'all') return true;
  if (filter === 'connected') return tile.server?.status === 'connected';
  if (filter === 'open') return tile.entry?.auth === 'open';
  return tile.category === filter;
}

export function addedFirst<T>(items: readonly T[], isAdded: (item: T) => boolean): { added: T[]; rest: T[] } {
  const added: T[] = [];
  const rest: T[] = [];
  for (const item of items) (isAdded(item) ? added : rest).push(item);
  return { added, rest };
}

export function matchesQuery(tile: ConnectorTile, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  return trimmed.split(/\s+/).every((word) => tile.haystack.includes(word));
}
