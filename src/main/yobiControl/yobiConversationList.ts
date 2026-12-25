import { searchConversations } from '../../shared/conversationSearch';
import { clipLine } from '../../shared/textBudget';
import type { OutputFile } from '../../shared/types';
import { compareOutputFilesByTime } from '../files';
import { writeOutUnseen } from '../flow/agent/shellApproval';
import type { DescribedRow, ToolCaller } from '../flow/agent/toolContracts';
import { ToolError } from '../mcp/inProcessServer';
import type { McpCallAccess } from '../mcp/mcpTypes';
import { localTime } from './localTime';
import { conversationTitles, type YobiConversationSearchDeps } from './yobiConversationSearch';
import { planRestore, type YobiTrashDeps } from './yobiTrash';

export type YobiConversation = OutputFile & { id: string };

export interface YobiTrashResult {
  moved: number;
  failed: number;
  busy: number;
}

export interface YobiConversationListDeps extends YobiConversationSearchDeps, Pick<YobiTrashDeps, 'listTrashed'> {
  now: () => Date;
  listConversations: () => Promise<YobiConversation[]>;
  trashConversations: (files: readonly YobiConversation[]) => Promise<YobiTrashResult>;
}

type Args = Record<string, unknown>;

export const OWNER_ASKS_ARG = '__yobi_owner_asks';

export function prepareConversationList(args: Args, access: McpCallAccess = {}): { args: Args } {
  const { [OWNER_ASKS_ARG]: _fromModel, ...asked } = args;
  return { args: access.ownConversations ? { ...asked, [OWNER_ASKS_ARG]: true } : asked };
}

const LIMIT = 20;
const LIMIT_MAX = 100;
const TITLE_MAX = 120;

function ageDays(file: OutputFile, now: Date): number | null {
  const time = Date.parse(file.timestamp);
  return Number.isNaN(time) ? null : (now.getTime() - time) / (24 * 60 * 60_000);
}

export async function listConversations(deps: YobiConversationListDeps, args: Args): Promise<unknown> {
  const files = await deps.listConversations();
  const titles = args[OWNER_ASKS_ARG] === true ? await conversationTitles(deps) : null;
  const titleOf = (file: OutputFile): string => titles?.get(file.path) ?? file.name;
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  const olderThan = typeof args.older_than_days === 'number' && args.older_than_days > 0 ? args.older_than_days : null;
  const limit = Math.min(Math.max(Math.floor(typeof args.limit === 'number' ? args.limit : LIMIT), 1), LIMIT_MAX);
  const now = deps.now();
  const ofAge = files.filter((file) => {
    if (olderThan === null) return true;
    const age = ageDays(file, now);
    return age !== null && age > olderThan;
  });
  const matching = query
    ? searchConversations(query, ofAge.map((file) => {
      const title = titleOf(file);
      return { raw: title, read: () => ({ item: file, title, turns: [title], text: title }) };
    }), compareOutputFilesByTime).map(({ item }) => item)
    : ofAge;
  return {
    total: files.length,
    matching: matching.length,
    conversations: matching.slice(0, limit).map((file) => {
      const time = new Date(file.timestamp);
      return {
        id: file.id,
        title: clipLine(titleOf(file), TITLE_MAX),
        ...(Number.isNaN(time.getTime()) ? {} : { last_changed: localTime(time) }),
        ...(file.turns ? { turns: file.turns } : {}),
        ...(file.pinned ? { pinned: true } : {}),
        ...(file.folder ? { folder: file.folder } : {}),
      };
    }),
    ...(matching.length > limit ? { note: `Only ${limit} of them are listed.` } : {}),
  };
}

export async function conversationsRequest(deps: Pick<YobiConversationListDeps, 'listConversations'>, args: Args): Promise<YobiConversation[]> {
  const ids = (Array.isArray(args.ids) ? args.ids : typeof args.ids === 'string' ? [args.ids] : [])
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    .map((value) => value.trim().replace(/\\/g, '/'));
  if (ids.length === 0) throw new ToolError('invalid_arguments', 'ids must name at least one conversation.');
  const files = await deps.listConversations();
  const byId = new Map(files.map((file) => [file.id, file]));
  const unknown = ids.filter((id) => !byId.has(id));
  if (unknown.length > 0) {
    throw new ToolError('not_found', `No conversation has the id ${unknown.slice(0, 3).map((id) => `"${id.slice(0, 80)}"`).join(', ')}. List the conversations and use their ids exactly; nothing was deleted.`);
  }
  return [...new Set(ids)].map((id) => byId.get(id)!);
}

export async function deleteConversations(deps: YobiConversationListDeps, args: Args): Promise<unknown> {
  const result = await deps.trashConversations(await conversationsRequest(deps, args));
  return {
    moved_to_recently_deleted: result.moved,
    ...(result.busy > 0 ? { left_in_use: result.busy } : {}),
    ...(result.failed > 0 ? { failed: result.failed } : {}),
    note: 'They can be restored for a while: yobi_restore_conversations, or Recently Deleted in Yobi\'s sidebar.',
  };
}

const NAMED_MAX = 10;

function namesRow(names: readonly string[]): DescribedRow {
  const items = names.slice(0, NAMED_MAX).map((name) => writeOutUnseen(clipLine(name, TITLE_MAX))).join('\n');
  const more = names.length - NAMED_MAX;
  return more > 0
    ? { key: 'items', value: items, valueKey: 'agent.mcp.confirm.itemsMore', vars: { items, count: String(more) } }
    : { key: 'items', value: items };
}

export async function deletedRows(deps: YobiConversationListDeps, args: Args, caller: ToolCaller): Promise<DescribedRow[]> {
  if (!caller.access?.ownConversations) return [];
  const [files, titles] = await Promise.all([conversationsRequest(deps, args), conversationTitles(deps)]);
  return [namesRow(files.map((file) => titles.get(file.path) ?? file.name))];
}

export async function restoredRows(deps: YobiConversationListDeps, args: Args, caller: ToolCaller): Promise<DescribedRow[]> {
  if (!caller.access?.ownConversations) return [];
  const picked = await planRestore(deps, args);
  return typeof picked === 'string' ? [] : [namesRow(picked.map(({ title }) => title))];
}
