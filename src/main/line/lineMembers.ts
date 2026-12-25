import { saneLimit, tsToIso, type ChatType } from './schema';
import { plainKindSql, type HasColumn } from './lineSearchSql';
import { goField, metaString, parseMeta } from './lineMessageParts';
import type { MentionTarget } from './lineMention';
import { colInt, colText, goCompare, type ChatSummary, type ReaderAccess } from './readerAccess';

export interface Member {
  id: string;
  name: string;
  is_me?: boolean;
  role?: string;
  state?: string;
  invited?: boolean;
  joined_at?: string;
  chat_id?: string;
  message_count: number;
  last_sent_at?: string;
}

export interface MemberList {
  chat: ChatSummary;
  members: Member[];
  total: number;
  note?: string;
}

const SQUARE_ROLES: Record<number, string> = { 1: 'admin', 2: 'co_admin', 10: 'member' };
const SQUARE_STATES: Record<number, string> = { 1: 'join_requested', 2: 'joined', 3: 'rejected', 4: 'left', 5: 'kicked', 6: 'banned', 7: 'deleted' };

function codeName(names: Record<number, string>, prefix: string, code: number): string {
  return names[code] ?? `${prefix}${code}`;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

interface MemberDraft {
  id: string;
  name: string;
  isMe: boolean;
  role: string;
  state: string;
  invited: boolean;
  joinedAt: string;
  chatId: string;
  messageCount: number;
  lastSentAt: string;
  lastMs: number;
}

function memberJson(d: MemberDraft): Member {
  return {
    id: d.id,
    name: d.name,
    ...(d.isMe ? { is_me: true } : {}),
    ...(d.role ? { role: d.role } : {}),
    ...(d.state ? { state: d.state } : {}),
    ...(d.invited ? { invited: true } : {}),
    ...(d.joinedAt ? { joined_at: d.joinedAt } : {}),
    ...(d.chatId ? { chat_id: d.chatId } : {}),
    message_count: d.messageCount,
    ...(d.lastSentAt ? { last_sent_at: d.lastSentAt } : {}),
  };
}

function sortMembers(members: MemberDraft[]): void {
  const stateRank = (state: string): number => (state === '' || state === 'joined' ? 0 : state === 'invited' ? 1 : 2);
  const roleRank = (role: string): number => (role === 'admin' || role === 'creator' ? 0 : role === 'co_admin' ? 1 : 2);
  members.sort((a, b) => stateRank(a.state) - stateRank(b.state)
    || roleRank(a.role) - roleRank(b.role)
    || b.messageCount - a.messageCount
    || b.lastMs - a.lastMs
    || goCompare(a.name, b.name)
    || goCompare(a.id, b.id));
}

interface GroupExtra {
  members: [string, number][];
  invitees: string[];
  creator: string;
}

function floatMap(value: unknown): [string, number][] | null {
  if (value === undefined || value === null) return [];
  if (!isJsonObject(value)) return null;
  const out: [string, number][] = [];
  for (const [key, v] of Object.entries(value)) {
    if (v === null) out.push([key, 0]);
    else if (typeof v === 'number' && Number.isFinite(v)) out.push([key, v]);
    else return null;
  }
  return out;
}

function groupExtraOf(raw: string): GroupExtra | null {
  let top: unknown;
  try {
    top = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  const none: GroupExtra = { members: [], invitees: [], creator: '' };
  if (top === null) return none;
  if (!isJsonObject(top)) return null;
  const group = goField(top, 'groupExtra');
  if (group === undefined || group === null) return none;
  if (!isJsonObject(group)) return null;
  const members = floatMap(goField(group, 'memberMids'));
  const invitees = floatMap(goField(group, 'inviteeMids'));
  const creator = goField(group, 'creator');
  if (!members || !invitees || (creator !== undefined && creator !== null && typeof creator !== 'string')) return null;
  return { members, invitees: invitees.map(([id]) => id), creator: typeof creator === 'string' ? creator : '' };
}

interface SenderStat {
  count: number;
  lastMs: number;
  fromName: string;
}

function addSenders(stats: Map<string, SenderStat>, add: (id: string, name: string) => MemberDraft): void {
  for (const id of stats.keys()) {
    if (id) add(id, '');
  }
}

export const DEFAULT_MEMBERS_LIMIT = 200;

type MemberSource = Pick<ReaderAccess, 'all' | 'columns' | 'nameMaps' | 'contacts' | 'ownMids'>;

function chatSenders(source: MemberSource, chatId: string, has: HasColumn): Map<string, SenderStat> {
  const ci = has('_contentInfo') ? '_contentInfo' : "'' AS _contentInfo";
  const out = new Map<string, SenderStat>();
  for (const row of source.all(
    `SELECT _from, count(*) AS c, max(_createdTime) AS t, ${ci} FROM _message WHERE _chatId=? AND ${plainKindSql(has)} GROUP BY _from`,
    [chatId],
  )) {
    out.set(colText(row._from), { count: colInt(row.c), lastMs: colInt(row.t), fromName: metaString(parseMeta(colText(row._contentInfo)), 'fromName') });
  }
  return out;
}

export function chatMembers(source: MemberSource, chat: ChatSummary, chatIds: () => Set<string>, limit?: number): MemberList {
  const contactMap = source.contacts();
  const own = source.ownMids();
  const maps = source.nameMaps();
  const has: HasColumn = (c) => source.columns('_message').has(c);
  const stats = chatSenders(source, chat.chat_id, has);
  const hasChat = chatIds();
  const out: MemberDraft[] = [];
  const add = (id: string, name: string): MemberDraft => {
    const stat = stats.get(id);
    const lastMs = stat?.lastMs ?? 0;
    const member: MemberDraft = {
      id, name, isMe: own.has(id), role: '', state: '', invited: false, joinedAt: '', chatId: '',
      messageCount: stat?.count ?? 0, lastSentAt: tsToIso(lastMs), lastMs,
    };
    if (!member.name) member.name = contactMap.get(id) || id;
    if (member.name === id && stat?.fromName) member.name = stat.fromName;
    if (hasChat.has(id)) member.chatId = id;
    out.push(member);
    return member;
  };
  let note: string | undefined;
  switch (chat.type) {
    case 'group':
      if (!groupMembers(source, chat.chat_id, add)) {
        note = 'no member list is stored for this group; listing the people who sent messages in it';
        addSenders(stats, add);
      }
      break;
    case 'open':
    case 'thread':
      if (squareMembers(source, chat.chat_id, chat.type, add)) {
        note = 'open-chat members are the users LINE has seen in this community, including people who left (see state); not a complete member list';
      } else {
        note = 'no member list is stored for this open chat; listing the people who sent messages in it';
        addSenders(stats, add);
      }
      break;
    case 'personal':
    case 'official':
    case 'self':
      if (maps.self) add(maps.self, maps.selfName);
      if (chat.type !== 'self') add(chat.chat_id, '');
      break;
    default:
      note = 'no member list is stored for this chat; listing the people who sent messages in it';
      addSenders(stats, add);
  }
  sortMembers(out);
  const total = out.length;
  return { chat, members: out.slice(0, saneLimit(limit, DEFAULT_MEMBERS_LIMIT)).map(memberJson), total, ...(note ? { note } : {}) };
}

function groupMembers(source: MemberSource, chatId: string, add: (id: string, name: string) => MemberDraft): boolean {
  const rows = source.all('SELECT _extra FROM _groupChat WHERE _chatMid=?', [chatId]);
  if (rows.length === 0) return false;
  const group = groupExtraOf(colText(rows[rows.length - 1]._extra));
  if (!group || group.members.length === 0) return false;
  const memberIds = new Set<string>();
  for (const [id, ts] of group.members) {
    memberIds.add(id);
    const member = add(id, '');
    member.state = 'joined';
    member.joinedAt = tsToIso(Math.trunc(ts));
    if (id === group.creator) member.role = 'creator';
  }
  for (const id of group.invitees) {
    if (memberIds.has(id)) continue;
    const member = add(id, '');
    member.state = 'invited';
    member.invited = true;
  }
  return true;
}

function squareMembers(source: MemberSource, chatId: string, type: ChatType, add: (id: string, name: string) => MemberDraft): boolean {
  const sqRows = source.all(
    type === 'thread' ? 'SELECT _squareMid FROM _squareThread WHERE _threadMid=?' : 'SELECT _squareMid FROM _squareChat WHERE _squareChatMid=?',
    [chatId],
  );
  const square = sqRows.length > 0 ? colText(sqRows[sqRows.length - 1]._squareMid) : '';
  if (!square) return false;
  let found = false;
  for (const row of source.all('SELECT _squareMemberMid, _displayName, _role, _membershipState FROM _squareMember WHERE _squareMid=?', [square])) {
    found = true;
    const member = add(colText(row._squareMemberMid), colText(row._displayName));
    member.role = codeName(SQUARE_ROLES, 'role_', colInt(row._role));
    member.state = codeName(SQUARE_STATES, 'state_', colInt(row._membershipState));
  }
  return found;
}

export function joinedMembers(source: MemberSource, chatId: string): Map<string, MentionTarget> | null {
  const contacts = source.contacts();
  const { ownName } = source.nameMaps();
  const drafts: MemberDraft[] = [];
  const found = groupMembers(source, chatId, (id, name) => {
    const draft: MemberDraft = { id, name, isMe: false, role: '', state: '', invited: false, joinedAt: '', chatId: '', messageCount: 0, lastSentAt: '', lastMs: 0 };
    drafts.push(draft);
    return draft;
  });
  if (!found) return null;
  const out = new Map<string, MentionTarget>();
  for (const { id, state } of drafts) {
    if (state !== 'joined') continue;
    const name = contacts.get(id);
    const own = ownName.get(id);
    out.set(id, { id, name: name || id, labels: [...(name ? [name] : []), ...(own ? [own] : [])] });
  }
  return out;
}
