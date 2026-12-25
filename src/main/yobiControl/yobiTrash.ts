import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { TrashedConversation } from '../../shared/types';
import { ToolError } from '../mcp/inProcessServer';
import { ALSO_NAMED } from '../mcp/schemaAliases';

export interface YobiTrashDeps {
  listTrashed: () => Promise<TrashedConversation[]>;
  restoreTrashed: (ids: readonly string[]) => Promise<number>;
}

export const YOBI_TRASH_TOOLS: Tool[] = [
  {
    name: 'yobi_list_deleted_conversations',
    description: 'List the conversations in Yobi\'s Recently Deleted, newest first, with their ids. query filters by title.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words in the title', [ALSO_NAMED]: ['search', 'title', 'keyword'] },
        limit: { type: 'number', description: 'Default 20, at most 100' },
      },
    },
    annotations: { title: 'List deleted conversations', readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  },
  {
    name: 'yobi_restore_conversations',
    description: 'Put deleted Yobi conversations back where they were. Pass ids from yobi_list_deleted_conversations; the user confirms.',
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Deleted conversation ids', [ALSO_NAMED]: ['conversations', 'conversation_ids', 'trash_ids'] } },
      required: ['ids'],
    },
    annotations: { title: 'Restore conversations', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
];

const LIMIT = 20;
const LIMIT_MAX = 100;

export async function listDeleted(deps: Pick<YobiTrashDeps, 'listTrashed'>, args: Record<string, unknown>): Promise<unknown> {
  const all = await deps.listTrashed();
  const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
  const limit = Math.min(Math.max(Math.floor(typeof args.limit === 'number' ? args.limit : LIMIT), 1), LIMIT_MAX);
  const matching = all.filter((item) => item.title.toLowerCase().includes(query));
  return {
    total: all.length,
    matching: matching.length,
    conversations: matching.slice(0, limit).map((item) => ({
      id: item.trashId, title: item.title, deleted: item.deletedAt, gone_for_good: item.expiresAt,
    })),
    ...(matching.length > limit ? { note: `Only the ${limit} deleted last are listed.` } : {}),
  };
}

export async function planRestore(deps: Pick<YobiTrashDeps, 'listTrashed'>, args: Record<string, unknown>): Promise<TrashedConversation[] | string> {
  const ids = (Array.isArray(args.ids) ? args.ids : [args.ids])
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    .map((value) => value.trim());
  if (ids.length === 0) return 'Nothing was restored. ids must name at least one deleted conversation.';
  const byId = new Map((await deps.listTrashed()).map((item) => [item.trashId, item]));
  const unknown = ids.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    return `Nothing was restored. Recently Deleted has no ${unknown.slice(0, 3).map((id) => `"${id.slice(0, 80)}"`).join(', ')}. Use the ids of yobi_list_deleted_conversations exactly.`;
  }
  return [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
}

export async function restoreDeleted(deps: YobiTrashDeps, args: Record<string, unknown>): Promise<unknown> {
  const picked = await planRestore(deps, args);
  if (typeof picked === 'string') throw new ToolError('invalid_arguments', picked);
  const restored = await deps.restoreTrashed(picked.map((item) => item.trashId));
  return {
    restored,
    ...(restored < picked.length
      ? { failed: picked.length - restored, note: 'Those not restored are still in yobi_list_deleted_conversations.' }
      : { titles: picked.map((item) => item.title) }),
  };
}
