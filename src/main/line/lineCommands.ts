import type { ChangeGate } from './approvedSend';
import { argOf, boolArg, invalid, limitArg, stringArg } from './lineArgs';
import { changesAs, runCommand, type CommandAnswer, type CommandHost } from './lineCommandHost';
import { fieldsArg, selectFields } from './lineFields';
import { resolvedNote, TOOL_WORDS } from './lineNotes';
import { rec, text } from './lineTimelineRun';
import type { Reactions } from './schema';
import { commandTarget, type NativeCommandParams, type NativeCommandWrite } from './nativeCommandContract';

type Args = Readonly<Record<string, unknown>>;

const MIN_NOTE_SEARCH = 2;

function required(args: Args, tool: string, name: string, ...also: string[]): string {
  const value = argOf(args, name, ...also);
  if (typeof value === 'number') throw invalid(`${name} needs an id as a string: a long number loses its last digits`);
  const given = stringArg(value).trim();
  if (!given) throw invalid(`${tool} requires ${name}`);
  return given;
}

function list(value: unknown, name: string): string[] {
  if (value === undefined || value === null || value === '') return [];
  return (Array.isArray(value) ? value : [value]).map((entry) => {
    if (typeof entry !== 'string' || !entry.trim()) throw invalid(`${name} takes contact ids or exact names as strings`);
    return entry.trim();
  });
}

const to = (args: Args, tool: string): string => required(args, tool, 'to', 'chat', 'chat_id');

interface Change { op: NativeCommandWrite; params: NativeCommandParams }

function changeGroup(args: Args): Change {
  const tool = TOOL_WORDS.groupChange;
  const action = stringArg(args.action).trim();
  const target = { to: to(args, tool) };
  const members = list(args.members, 'members');
  if (action === 'rename') {
    if (members.length > 0) throw invalid('members does not go with action rename');
    return { op: 'group_rename', params: { ...target, name: required(args, tool, 'name') } };
  }
  if (action !== 'invite' && action !== 'cancel_invite') throw invalid(`${tool} requires action: rename, invite or cancel_invite`);
  if (stringArg(args.name).trim()) throw invalid(`name does not go with action ${action}`);
  if (members.length === 0) throw invalid(`${tool} with action ${action} requires members`);
  return { op: action === 'invite' ? 'group_invite' : 'group_cancel_invite', params: { ...target, members } };
}

function changeFriend(args: Args): Change {
  const tool = TOOL_WORDS.friendChange;
  const id = required(args, tool, 'id', 'contact_id');
  const given = (['nickname', 'favorite', 'hidden'] as const).filter((name) => args[name] !== undefined && args[name] !== null);
  if (given.length !== 1) throw invalid(`${tool} takes one change at a time: nickname ("" clears it), favorite or hidden`);
  const [change] = given;
  if (change === 'nickname') return { op: 'friend', params: { id, change, value: stringArg(args.nickname).trim() } };
  return { op: 'friend', params: { id, change, value: boolArg(args[change], change) ? 'on' : 'off' } };
}

function markRead(args: Args): Change {
  const tool = TOOL_WORDS.markRead;
  const id = stringArg(args.id).trim();
  if (!id && args.dry_run !== true) throw invalid(`${tool} requires id: the message_id its dry_run showed, so nothing newer is marked`);
  return { op: 'mark_read', params: { to: to(args, tool), ...(id ? { id } : {}) } };
}

function changeAnnouncement(args: Args): Change {
  const tool = TOOL_WORDS.announcementChange;
  const action = stringArg(args.action).trim();
  if (action !== 'add' && action !== 'remove') throw invalid(`${tool} requires action: add or remove`);
  return { op: `announcement_${action}`, params: { to: to(args, tool), id: required(args, tool, 'id') } };
}

const CHANGES: Readonly<Record<string, (args: Args) => Change>> = {
  [TOOL_WORDS.forward]: (args) => ({ op: 'forward', params: { to: to(args, TOOL_WORDS.forward), id: required(args, TOOL_WORDS.forward, 'id', 'message_id') } }),
  [TOOL_WORDS.sticker]: (args) => {
    const replyTo = stringArg(args.reply_to).trim();
    return { op: 'sticker', params: { to: to(args, TOOL_WORDS.sticker), sticker: required(args, TOOL_WORDS.sticker, 'sticker'), ...(replyTo ? { replyTo } : {}) } };
  },
  [TOOL_WORDS.markRead]: markRead,
  [TOOL_WORDS.announcementChange]: changeAnnouncement,
  [TOOL_WORDS.groupCreate]: (args) => {
    const members = list(args.members, 'members');
    if (members.length === 0) throw invalid(`${TOOL_WORDS.groupCreate} requires members: who to invite`);
    return { op: 'group_create', params: { name: required(args, TOOL_WORDS.groupCreate, 'name', 'title'), members } };
  },
  [TOOL_WORDS.groupChange]: changeGroup,
  [TOOL_WORDS.friendChange]: changeFriend,
  [TOOL_WORDS.noteShare]: (args) => ({
    op: 'note_share',
    params: { from: required(args, TOOL_WORDS.noteShare, 'from', 'chat', 'from_chat'), id: required(args, TOOL_WORDS.noteShare, 'id', 'post_id', 'note_id'), to: required(args, TOOL_WORDS.noteShare, 'to') },
  }),
};

function pinned(params: NativeCommandParams, plan: Readonly<Record<string, unknown>>): NativeCommandParams {
  const members = Array.isArray(plan.members) ? plan.members.map((one) => text(rec(one).id)).filter(Boolean) : [];
  return {
    ...params,
    ...(params.to ? { to: text(plan.to) || text(plan.chat_id) || params.to } : {}),
    ...(params.from ? { from: text(plan.from) || params.from } : {}),
    ...(params.members && members.length > 0 ? { members } : {}),
  };
}

async function change(host: CommandHost, { op, params }: Change, args: Args): Promise<CommandAnswer> {
  const wanted: NativeCommandParams = { ...params, ...(boolArg(args.allow_duplicate, 'allow_duplicate') ? { allowDuplicate: true } : {}) };
  const preview = await runCommand(host, op, { ...wanted, dryRun: true });
  if (boolArg(args.dry_run, 'dry_run')) return preview;
  const plan = rec(preview.value);
  const target = commandTarget(plan);
  host.mayGo?.(await changesAs(host, target, text(plan.chat_type)), target);
  return runCommand(host, op, pinned(wanted, plan), true);
}

async function announcements(host: CommandHost, args: Args): Promise<CommandAnswer> {
  return runCommand(host, 'announcements', { to: required(args, TOOL_WORDS.announcements, 'chat', 'chat_id', 'to') });
}

async function stickers(host: CommandHost, args: Args): Promise<CommandAnswer> {
  const limit = limitArg(args.limit) || 200;
  const { value, notes } = await runCommand(host, 'stickers', { query: stringArg(args.query).trim() });
  const rows = Array.isArray(value) ? value : [];
  const cut = rows.length > limit ? [`note: returned ${limit} of ${rows.length} packages; add a query`] : [];
  return { value: rows.slice(0, limit), notes: [...notes, ...cut] };
}

const READS: Readonly<Record<string, (host: CommandHost, args: Args) => Promise<CommandAnswer>>> = {
  [TOOL_WORDS.announcements]: announcements,
  [TOOL_WORDS.stickers]: stickers,
};

export function callLineCommandTool(host: () => CommandHost, name: string, args: Args, mayGo?: ChangeGate): Promise<CommandAnswer> | null {
  if (Object.hasOwn(READS, name)) return READS[name](host(), args);
  if (!Object.hasOwn(CHANGES, name)) return null;
  const wanted = CHANGES[name](args);
  return change({ ...host(), ...(mayGo ? { mayGo } : {}) }, wanted, args);
}

export async function searchNotes(host: CommandHost, args: Args): Promise<CommandAnswer> {
  const tool = TOOL_WORDS.notes;
  const stray = ['id', 'since', 'until', 'cursor'].find((name) => stringArg(args[name]).trim() !== '');
  if (stray) throw invalid(`${stray} does not go with search`);
  const query = stringArg(args.search).trim();
  if ([...query].length < MIN_NOTE_SEARCH) throw invalid(`search needs at least ${MIN_NOTE_SEARCH} characters`);
  const limit = limitArg(args.limit);
  const comments = limitArg(args.comments, 'comments');
  return runCommand(host, 'note_search', {
    to: required(args, tool, 'chat', 'chat_id'), query,
    ...(limit > 0 ? { limit } : {}), ...(comments > 0 ? { comments } : {}), ...(boolArg(args.ids, 'ids') ? { ids: true } : {}),
  });
}

export async function communityMembers(host: CommandHost, chat: { chat_id: string; name: string; type: string }, args: Args): Promise<CommandAnswer> {
  const fields = fieldsArg('line_get_members', args.fields);
  const query = stringArg(args.query).trim();
  const limit = limitArg(args.limit);
  const { value, notes } = await runCommand(host, 'members', {
    to: chat.chat_id, ...(query ? { query } : {}), ...(limit > 0 ? { limit } : {}), ...(boolArg(args.offline, 'offline') ? { offline: true } : {}),
  });
  const found = rec(value);
  const members = (Array.isArray(found.members) ? found.members : []) as object[];
  const resolved = resolvedNote(stringArg(argOf(args, 'chat', 'chat_id')), chat);
  if (resolved) notes.unshift(resolved);
  if (text(found.note)) notes.push(`note: ${text(found.note)}`);
  if (typeof found.total === 'number' && found.total > members.length) notes.push(`note: returned ${members.length} of ${found.total} members; raise limit (max 5000)`);
  return { value: selectFields(members, fields), notes };
}

export async function senderNames(host: CommandHost, chatId: string, ids: string[]): Promise<Record<string, unknown>> {
  return rec((await runCommand(host, 'sender_names', { to: chatId, members: ids })).value);
}

export async function communityReactions(host: CommandHost, chatId: string, id: string): Promise<{ reactions: Reactions | undefined; notes: string[] }> {
  const { value, notes } = await runCommand(host, 'reactors', { to: chatId, id });
  return { reactions: (rec(value).reactions as Reactions | null | undefined) ?? undefined, notes };
}
