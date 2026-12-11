import type { NotionUpdate } from '../../shared/notion/notionDiff';
import {
  classifyNotionError,
  parseFetchResult,
  parsePageList,
  parseSearchResult,
  type NotionCallError,
  type NotionPage,
  type NotionPageList,
  type NotionSearchHit,
} from '../../shared/notion/notionFetch';
import { getMcpRegistry, McpNotConnectedError } from '../mcp/mcpRegistry';

export type NotionWrite = { ok: true; queued: boolean } | { ok: false; error: NotionCallError };

export interface NotionApi {
  server: string;
  fetch(page: string): Promise<NotionPage | { error: NotionCallError | 'notPage' }>;
  update(page: string, update: NotionUpdate): Promise<NotionWrite>;
  insert(page: string, content: string): Promise<NotionWrite>;
  setTitle(page: string, title: string): Promise<NotionWrite>;
  search(query: string): Promise<NotionSearchHit[] | { error: NotionCallError }>;
  list(kind: NotionListKind, limit: number, cursor?: string): Promise<NotionPageList | null | { error: NotionCallError }>;
}

export type NotionListKind = 'favorites' | 'recent';

const FETCH_TOOL = 'notion-fetch';
const UPDATE_TOOL = 'notion-update-page';
const SEARCH_TOOL = 'notion-search';
const LIST_TOOL = 'notion-list-pages';
const OLD_LIST_TOOLS: Record<NotionListKind, string> = {
  favorites: 'notion-list-favorite-pages',
  recent: 'notion-list-recent-pages',
};

function errorOf(err: unknown): NotionCallError {
  if (err instanceof McpNotConnectedError) return 'notConnected';
  return classifyNotionError(err instanceof Error ? err.message : String(err));
}

export function findNotionServer(server?: string): string | null {
  const registry = getMcpRegistry();
  if (!registry) return null;
  const connected = registry.getConnectedTools().filter(({ tools }) => {
    const names = new Set(tools.map((tool) => tool.name));
    return names.has(FETCH_TOOL) && names.has(UPDATE_TOOL);
  });
  if (server === undefined) return connected[0]?.serverId ?? null;
  if (connected.some((entry) => entry.serverId === server)) return server;
  const stillConfigured = registry.listServers().some((entry) => entry.id === server);
  return !stillConfigured && connected.length === 1 ? connected[0]?.serverId ?? null : null;
}

export function notionApiFor(preferred?: string): NotionApi | null {
  const server = findNotionServer(preferred);
  const registry = getMcpRegistry();
  if (!server || !registry) return null;

  const call = async (tool: string, args: Record<string, unknown>, replayable: boolean): Promise<{ text: string } | { error: NotionCallError }> => {
    try {
      const result = await registry.callTool(server, tool, args, undefined, replayable);
      return result.isError ? { error: classifyNotionError(result.text) } : { text: result.text };
    } catch (err: unknown) {
      return { error: errorOf(err) };
    }
  };
  const write = async (args: Record<string, unknown>): Promise<NotionWrite> => {
    const result = await call(UPDATE_TOOL, { ...args, allow_async: false }, false);
    if ('error' in result) return { ok: false, error: result.error };
    return { ok: true, queued: /"async_task"|"task_id"/.test(result.text) };
  };

  return {
    server,
    async fetch(page) {
      const result = await call(FETCH_TOOL, { id: page }, true);
      if ('error' in result) return result;
      const parsed = parseFetchResult(result.text);
      if ('error' in parsed) return { error: parsed.error === 'notPage' ? 'notPage' : 'failed' };
      return parsed;
    },
    update: (page, update) => write({
      page_id: page,
      command: 'update_content',
      content_updates: [{ old_str: update.old_str, new_str: update.new_str }],
    }),
    insert: (page, content) => write({ page_id: page, command: 'insert_content', content }),
    setTitle: (page, title) => write({ page_id: page, command: 'update_properties', properties: { title } }),
    async search(query) {
      const result = await call(SEARCH_TOOL, { query, page_size: 20, max_highlight_length: 0 }, true);
      if ('error' in result) return result;
      return parseSearchResult(result.text);
    },
    async list(kind, limit, cursor) {
      const offered = registry.getConnectedTools().find((entry) => entry.serverId === server)?.tools ?? [];
      const tool = [LIST_TOOL, OLD_LIST_TOOLS[kind]].find((name) => offered.some((entry) => entry.name === name));
      if (!tool) return null;
      const source = tool === LIST_TOOL ? { source: kind } : {};
      const result = await call(tool, { ...source, limit, ...(cursor ? { cursor } : {}) }, true);
      if ('error' in result) return result;
      return parsePageList(result.text);
    },
  };
}
