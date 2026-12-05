import {
  buildContactsMap,
  buildNameMaps,
  contentTypeName,
  fileNameOf,
  MAX_LIMIT,
  ownMidsOf,
  parseMessageRow,
  resolveChat,
  saneLimit,
  setRowMs,
  tsToIso,
  type ChatType,
  type MessageRow,
  type NameMaps,
  type ParsedMessage,
} from './schema';
import {
  eventSql, foldString, MATCH_FN, plainKindSql, registerLineMatch, SEARCH_TYPE_NAMES, searchTerms, typeFilter, unsentSql, visibleSql, type HasColumn,
} from './lineSearchSql';
import { listContacts as listContactRows, type ContactList, type ContactSummary } from './lineContacts';
import { isChatIdPrefix, isPersonIn, pickChat, senderMids as resolveSenderMids, type Person, type SenderLookup } from './lineIdentity';
import { downloadedPath, localSearchDirs, probableLocalPath } from './lineLocalFile';
import { goField, goTrimSpace, metaNumber, metaString, parseEventInfo, parseMeta, storedName } from './lineMessageParts';
import { LineError } from './errors';
import type { MentionTarget } from './lineMention';
import type { NativeChannelToken } from './nativeContract';
import { ownReaction } from './lineReactions';
import { markThreadRoot, THREAD_ROOTS_SQL, threadRootsOf, type ThreadRoot } from './lineThreadMark';

const MISSING_SCHEMA = /no such (table|column)/i;
const LOCKED = /database is (locked|busy)|\bSQLITE_BUSY\b/i;

export interface Queryable {
  all(sql: string, params?: unknown[]): Record<string, unknown>[];
  get(sql: string, params?: unknown[]): Record<string, unknown> | undefined;
  register(name: string, fn: (...args: unknown[]) => unknown): void;
}

export interface ChatSummary {
  chat_id: string;
  name: string;
  type: ChatType;
  last_message_at?: string;
  parent_chat_id?: string;
  member_count?: number;
  hidden?: boolean;
  muted?: boolean;
  pinned?: boolean;
}

export interface UnreadChat {
  chat_id: string;
  name: string;
  type: ChatType;
  unread_count: number;
  available_count: number;
  missing_count: number;
  fully_synced: boolean;
  messages: ParsedMessage[];
}

export type { ContactList, ContactSummary } from './lineContacts';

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

export interface StatsGroup {
  sender_id?: string;
  sender?: string;
  from_me?: boolean;
  day?: string;
  hour?: number;
  type?: string;
  count: number;
  first_sent_at: string;
  last_sent_at: string;
}

export interface StatsResult {
  chat_id: string;
  chat_name: string;
  chat_type: ChatType;
  by: string;
  include_events: boolean;
  total: number;
  first_sent_at?: string;
  last_sent_at?: string;
  group_count: number;
  groups: StatsGroup[];
}

export interface FileHit {
  chat_id: string;
  chat_name: string;
  chat_type: ChatType;
  sender: string;
  sender_id?: string;
  filename: string;
  file_size?: number;
  sent_at?: string;
  expires_at?: string;
  expired: boolean;
  e2ee?: boolean;
  from_me?: boolean;
  id: string;
  local_path?: string;
  probable_local_path?: string;
}

export interface FindFileOptions {
  query?: string;
  ext?: string;
  chat?: string;
  chatId?: string;
  chatType?: string;
  from?: string;
  senderMids?: string[];
  sinceTs?: number;
  untilTs?: number;
  limit?: number;
  order?: 'asc' | 'desc';
  localSearch?: boolean;
}

export interface LineStatus {
  newest_message_at?: string;
  oldest_message_at?: string;
  stale_chats: { count: number; chat_ids: string[] };
}

const STALE_SLACK_MS = 60_000;
const MAX_STALE_IDS = 5;


export interface MessageHit extends ParsedMessage {
  chat_id: string;
  chat_name: string;
  chat_type: ChatType;
}

export interface SearchOptions {
  query?: string;
  from?: string;
  senderMids?: string[];
  chat?: string;
  chatId?: string;
  chatType?: string;
  contentType?: string;
  sinceTs?: number;
  untilTs?: number;
  limit?: number;
  excludeOfficial?: boolean;
  order?: 'asc' | 'desc';
}

const T = {
  chat: '_chat',
  message: '_message',
  contact: '_contact',
  buddyDetail: '_buddyDetail',
  group: '_groupChat',
  room: '_room',
  square: '_squareChat',
  squareMember: '_squareMember',
  squareCommunity: '_square',
  squareThread: '_squareThread',
  chatOption: '_chatOption',
  profile: '_profile',
  myKeyChain: '_myE2EEKeyChain',
  chatKeys: '_chatE2EEPublicKeys',
  channelToken: '_channelToken',
} as const;

export function namedChats(chats: ChatSummary[]): ChatSummary[] {
  return chats.filter((chat) => chat.name !== chat.chat_id);
}

const SQUARE_ROLES: Record<number, string> = { 1: 'admin', 2: 'co_admin', 10: 'member' };
const SQUARE_STATES: Record<number, string> = { 1: 'join_requested', 2: 'joined', 3: 'rejected', 4: 'left', 5: 'kicked', 6: 'banned', 7: 'deleted' };

function codeName(names: Record<number, string>, prefix: string, code: number): string {
  return names[code] ?? `${prefix}${code}`;
}

function colText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function colInt(value: unknown): number {
  return Math.trunc(Number(value)) || 0;
}

function goCompare(a: string, b: string): number {
  if (a === b) return 0;
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function displaySender(contacts: Map<string, string>, mid: string, contentInfo: string, eventJson: string): string {
  const known = contacts.get(mid) || mid;
  if (known !== mid) return known;
  return storedName(mid, parseMeta(contentInfo), parseEventInfo(eventJson)) || mid;
}

function e2eeMarked(mark: unknown): boolean {
  if (typeof mark === 'number') return mark !== 0;
  if (typeof mark === 'string') return mark !== '' && mark !== '0';
  return false;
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

function statsTypeName(code: number): string {
  if (code === -1) return 'event';
  if (code === -2) return 'unsent';
  return contentTypeName(code);
}

function sortStatsGroups(groups: StatsGroup[], by: string): void {
  if (by === 'sender' || by === 'type') {
    groups.sort((a, b) => b.count - a.count || goCompare(`${a.sender_id ?? ''}${a.type ?? ''}`, `${b.sender_id ?? ''}${b.type ?? ''}`));
  } else if (by === 'day') {
    groups.sort((a, b) => goCompare(a.day ?? '', b.day ?? ''));
  } else if (by === 'hour') {
    groups.sort((a, b) => (a.hour ?? 0) - (b.hour ?? 0));
  }
}

export const DEFAULT_MEMBERS_LIMIT = 200;
export const DEFAULT_STATS_LIMIT = 100;
export const DEFAULT_FIND_FILE_LIMIT = 200;
export const STATS_GROUPINGS = ['sender', 'day', 'hour', 'type'] as const;

const NAME_CACHE_TTL_MS = 60_000;

interface Cached<T> {
  at: number;
  value: T;
}

interface ChatRow {
  summary: ChatSummary;
  alt: string;
  activityMs: number;
}

export interface ReaderAccess {
  all(sql: string, params?: unknown[]): Record<string, unknown>[];
  get(sql: string, params?: unknown[]): Record<string, unknown> | undefined;
  columns(table: string): Set<string>;
  nameMaps(): NameMaps;
  contacts(): Map<string, string>;
  ownMids(): Set<string>;
  threadRoots(): Map<string, ThreadRoot>;
  parser(): (row: Record<string, unknown>) => ParsedMessage;
}

export class LineReader {
  private cachedMaps: Cached<NameMaps> | null = null;
  private cachedContacts: Cached<Map<string, string>> | null = null;
  private cachedOwnMids: Cached<Set<string>> | null = null;
  private cachedRoots: Cached<Map<string, ThreadRoot>> | null = null;
  private tableCols = new Map<string, Set<string>>();
  private matchRegistered = false;

  constructor(
    private readonly q: Queryable,
    private readonly onUnreadable?: () => void,
  ) {}

  private safeAll(sql: string, params?: unknown[]): Record<string, unknown>[] {
    try {
      return this.q.all(sql, params);
    } catch (err) {
      return this.emptyOrThrow(err, []);
    }
  }

  private safeGet(sql: string, params?: unknown[]): Record<string, unknown> | undefined {
    try {
      return this.q.get(sql, params);
    } catch (err) {
      return this.emptyOrThrow(err, undefined);
    }
  }

  private emptyOrThrow<T>(err: unknown, empty: T): T {
    const message = err instanceof Error ? err.message : String(err);
    if (MISSING_SCHEMA.test(message)) return empty;
    if (LOCKED.test(message)) throw new LineError('DB_LOCKED', 'The LINE database is locked.');
    this.onUnreadable?.();
    throw new LineError('DB_UNREADABLE', 'The LINE database could not be read; it will be reopened on the next request.');
  }

  private fresh<T>(cached: Cached<T> | null): T | null {
    return cached && Date.now() - cached.at < NAME_CACHE_TTL_MS ? cached.value : null;
  }

  private tableColumns(table: string): Set<string> {
    const cached = this.tableCols.get(table);
    if (cached) return cached;
    const rows = this.safeAll(`SELECT name FROM pragma_table_info('${table}')`);
    const cols = new Set(rows.map((row) => String(row.name)));
    this.tableCols.set(table, cols);
    return cols;
  }

  private messageColumns(): Set<string> {
    return this.tableColumns(T.message);
  }

  private ensureMatchFn(): void {
    if (this.matchRegistered) return;
    registerLineMatch((name, fn) => this.q.register(name, fn));
    this.matchRegistered = true;
  }

  private nameMaps(): NameMaps {
    const hit = this.fresh(this.cachedMaps);
    if (hit) return hit;
    const value = buildNameMaps({
      groups: this.safeAll(`SELECT _chatMid, _chatName FROM ${T.group}`) as never,
      squares: this.safeAll(`SELECT _squareChatMid, _name FROM ${T.square}`) as never,
      contacts: this.safeAll(`SELECT _mid, _displayName, _displayNameOverridden, _type FROM ${T.contact} WHERE _mid<>''`) as never,
      officials: [
        ...this.safeAll(`SELECT _mid FROM ${T.contact} WHERE _capableBuddy=1`),
        ...this.safeAll(`SELECT _mid FROM ${T.buddyDetail}`),
      ].map((row) => String(row._mid)),
      rooms: this.safeAll(`SELECT _mid FROM ${T.room}`) as never,
      threads: this.safeAll(`SELECT _threadMid, _chatMid FROM ${T.squareThread}`) as never,
      midTypes: this.safeAll(`SELECT _id, _midType FROM ${T.chat} WHERE _midType IS NOT NULL`) as never,
      profile: this.safeAll(`SELECT _mid, _displayName FROM ${T.profile}`) as never,
    });
    this.cachedMaps = { at: Date.now(), value };
    return value;
  }

  private contactsMap(): Map<string, string> {
    const hit = this.fresh(this.cachedContacts);
    if (hit) return hit;
    const value = buildContactsMap({
      contacts: this.safeAll(`SELECT _mid, _displayName, _displayNameOverridden FROM ${T.contact} WHERE _mid<>''`) as never,
      squareMembers: this.safeAll(`SELECT _squareMemberMid, _displayName FROM ${T.squareMember}`) as never,
      profile: this.safeAll(`SELECT _mid, _displayName FROM ${T.profile}`) as never,
    });
    this.cachedContacts = { at: Date.now(), value };
    return value;
  }

  private ownMids(): Set<string> {
    const hit = this.fresh(this.cachedOwnMids);
    if (hit) return hit;
    const value = ownMidsOf({
      profile: this.safeAll(`SELECT _mid, _displayName FROM ${T.profile}`) as never,
      squares: this.safeAll(`SELECT _myMemberId FROM ${T.squareCommunity}`) as never,
    });
    this.cachedOwnMids = { at: Date.now(), value };
    return value;
  }

  private threadRoots(): Map<string, ThreadRoot> {
    const hit = this.fresh(this.cachedRoots);
    if (hit) return hit;
    const value = threadRootsOf(this.safeAll(THREAD_ROOTS_SQL));
    this.cachedRoots = { at: Date.now(), value };
    return value;
  }

  private rowParser(): (row: Record<string, unknown>) => ParsedMessage {
    const contactMap = this.contactsMap();
    const own = this.ownMids();
    const roots = this.threadRoots();
    return (row) => markThreadRoot(parseMessageRow(row as MessageRow, contactMap, own), roots);
  }

  access(): ReaderAccess {
    return {
      all: (sql, params) => this.safeAll(sql, params),
      get: (sql, params) => this.safeGet(sql, params),
      columns: (table) => this.tableColumns(table),
      nameMaps: () => this.nameMaps(),
      contacts: () => this.contactsMap(),
      ownMids: () => this.ownMids(),
      threadRoots: () => this.threadRoots(),
      parser: () => this.rowParser(),
    };
  }

  private loadChatRows(): ChatRow[] {
    const maps = this.nameMaps();
    const rows = this.safeAll(`SELECT _id, _lastUpdatedTime FROM ${T.chat} ORDER BY _lastUpdatedTime DESC`);
    const lastMsg = new Map<string, number>();
    for (const m of this.safeAll(`SELECT _chatId, max(_createdTime) AS t FROM ${T.message} GROUP BY _chatId`)) {
      lastMsg.set(String(m._chatId), Number(m.t) || 0);
    }
    const memberCounts = new Map<string, number>();
    for (const g of this.safeAll(
      `SELECT _chatMid, CASE WHEN json_valid(_extra) THEN (SELECT count(*) FROM json_each(_extra,'$.groupExtra.memberMids')) END AS n FROM ${T.group}`,
    )) {
      const n = Number(g.n);
      if (Number.isFinite(n) && n > 0) memberCounts.set(String(g._chatMid), n);
    }
    const options = new Map<string, { hidden: boolean; muted: boolean; pinned: boolean }>();
    for (const o of this.safeAll(`SELECT _id, _hidden, _notification, _pinnedTime FROM ${T.chatOption}`)) {
      options.set(String(o._id), {
        hidden: Number(o._hidden) === 1,
        muted: o._notification != null && Number(o._notification) === 0,
        pinned: o._pinnedTime != null && Number(o._pinnedTime) > 0,
      });
    }
    const out: ChatRow[] = [];
    for (const row of rows) {
      const chatId = String(row._id);
      const info = resolveChat(chatId, maps);
      const activityMs = Math.max(Number(row._lastUpdatedTime) || 0, lastMsg.get(chatId) || 0);
      const summary: ChatSummary = setRowMs({ chat_id: chatId, name: info.name, type: info.type }, activityMs);
      const lastAt = tsToIso(activityMs);
      if (lastAt) summary.last_message_at = lastAt;
      if (info.parent) summary.parent_chat_id = info.parent;
      const mc = memberCounts.get(chatId);
      if (mc) summary.member_count = mc;
      const opt = options.get(chatId);
      if (opt?.hidden) summary.hidden = true;
      if (opt?.muted) summary.muted = true;
      if (opt?.pinned) summary.pinned = true;
      out.push({ summary, alt: info.alt ?? '', activityMs });
    }
    out.sort((a, b) => b.activityMs - a.activityMs);
    return out;
  }

  listChats(opts?: { query?: string; chatType?: string; limit?: number }): ChatSummary[] {
    const limit = saneLimit(opts?.limit, 50);
    const raw = opts?.query ?? '';
    const low = raw.trim().toLowerCase();
    const idPrefix = isChatIdPrefix(low);
    const out: ChatSummary[] = [];
    for (const { summary, alt } of this.loadChatRows()) {
      if (out.length >= limit) break;
      if (opts?.chatType && summary.type !== opts.chatType) continue;
      if (
        low && summary.chat_id !== raw && !(idPrefix && summary.chat_id.startsWith(low))
        && !summary.name.toLowerCase().includes(low) && !alt.toLowerCase().includes(low)
      ) continue;
      out.push(summary);
    }
    return out;
  }

  getHistory(chatId: string, sinceTs: number, untilTs: number, limit = 500): ParsedMessage[] {
    const lim = saneLimit(limit, 500);
    const parse = this.rowParser();
    const rows = this.safeAll(
      `SELECT * FROM ${T.message} WHERE _chatId=? AND _createdTime>=? AND _createdTime<=? ORDER BY _createdTime ASC LIMIT ?`,
      [chatId, sinceTs * 1000, untilTs * 1000 + 999, lim],
    );
    return rows.map(parse);
  }

  getLatestHistory(chatId: string, limit = 200): ParsedMessage[] {
    const lim = saneLimit(limit, 200);
    const parse = this.rowParser();
    const rows = this.safeAll(`SELECT * FROM ${T.message} WHERE _chatId=? ORDER BY _createdTime DESC LIMIT ?`, [chatId, lim]);
    rows.reverse();
    return rows.map(parse);
  }

  resolveChatInfo(arg: string, exactOnly = false): ChatSummary {
    return pickChat(arg, this.loadChatRows(), exactOnly, (needle) => isPersonIn(this.loadPeople(), needle)).summary;
  }

  resolveChatId(arg: string, exactOnly = false): string {
    return this.resolveChatInfo(arg, exactOnly).chat_id;
  }

  private loadPeople(): Person[] {
    const own = this.ownMids();
    const out: Person[] = [];
    for (const row of this.safeAll(`SELECT _mid, _displayName FROM ${T.profile}`)) {
      out.push({ id: String(row._mid), name: (row._displayName as string) ?? '', source: 'me' });
    }
    for (const row of this.safeAll(`SELECT _mid, _displayName, _displayNameOverridden FROM ${T.contact} WHERE _mid<>''`)) {
      const id = String(row._mid);
      const name = (row._displayName as string) ?? '';
      const nick = (row._displayNameOverridden as string) ?? '';
      out.push({ id, name, source: 'contact' });
      if (nick && nick !== name) out.push({ id, name: nick, source: 'contact' });
    }
    const communities = new Map<string, string>();
    for (const row of this.safeAll(`SELECT _mid, _name FROM ${T.squareCommunity}`)) {
      communities.set(String(row._mid), (row._name as string) ?? '');
    }
    for (const row of this.safeAll(`SELECT _squareMemberMid, _displayName, _squareMid FROM ${T.squareMember}`)) {
      const id = String(row._squareMemberMid);
      const sq = String(row._squareMid ?? '');
      out.push({ id, name: (row._displayName as string) ?? '', source: own.has(id) ? 'me' : 'open_chat_member', community: communities.get(sq) || sq });
    }
    return out;
  }

  readAround(messageId: string, limit?: number, chatArg?: string): ParsedMessage[] {
    const { chatId, at } = this.messageAt(messageId);
    if (chatArg) {
      const want = this.resolveChatId(chatArg);
      if (want !== chatId) throw new LineError('INVALID_ARGUMENT', `message ${messageId} is in chat ${chatId}, not ${want}`);
    }
    const lim = saneLimit(limit, 20);
    const before = Math.floor(lim / 2);
    const parse = this.rowParser();
    const older = this.safeAll(
      `SELECT * FROM ${T.message} WHERE _chatId=? AND (_createdTime<? OR (_createdTime=? AND _id<?)) ORDER BY _createdTime DESC, _id DESC LIMIT ?`,
      [chatId, at, at, messageId, before],
    );
    const newer = this.safeAll(
      `SELECT * FROM ${T.message} WHERE _chatId=? AND (_createdTime>? OR (_createdTime=? AND _id>=?)) ORDER BY _createdTime ASC, _id ASC LIMIT ?`,
      [chatId, at, at, messageId, lim - before],
    );
    older.reverse();
    return [...older, ...newer].map(parse);
  }

  messageChat(messageId: string): string {
    return this.messageAt(messageId).chatId;
  }

  private messageAt(messageId: string): { chatId: string; at: number } {
    const row = this.safeGet(`SELECT _chatId, _createdTime FROM ${T.message} WHERE _id=?`, [messageId]);
    if (!row) throw new LineError('INVALID_ARGUMENT', `no message with id ${messageId} in the local database`);
    return { chatId: String(row._chatId), at: Number(row._createdTime) || 0 };
  }

  private chatSenders(chatId: string, has: HasColumn): Map<string, SenderStat> {
    const ci = has('_contentInfo') ? '_contentInfo' : "'' AS _contentInfo";
    const out = new Map<string, SenderStat>();
    for (const row of this.safeAll(
      `SELECT _from, count(*) AS c, max(_createdTime) AS t, ${ci} FROM ${T.message} WHERE _chatId=? AND ${plainKindSql(has)} GROUP BY _from`,
      [chatId],
    )) {
      out.set(colText(row._from), { count: colInt(row.c), lastMs: colInt(row.t), fromName: metaString(parseMeta(colText(row._contentInfo)), 'fromName') });
    }
    return out;
  }

  members(chatArg: string, limit?: number): MemberList {
    const chat = this.resolveChatInfo(chatArg);
    const contactMap = this.contactsMap();
    const own = this.ownMids();
    const maps = this.nameMaps();
    const has: HasColumn = (c) => this.messageColumns().has(c);
    const stats = this.chatSenders(chat.chat_id, has);
    const hasChat = new Set(this.loadChatRows().map((row) => row.summary.chat_id));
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
        if (!this.groupMembers(chat.chat_id, add)) {
          note = 'no member list is stored for this group; listing the people who sent messages in it';
          addSenders(stats, add);
        }
        break;
      case 'open':
      case 'thread':
        if (this.squareMembers(chat.chat_id, chat.type, add)) {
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

  private groupMembers(chatId: string, add: (id: string, name: string) => MemberDraft): boolean {
    const rows = this.safeAll(`SELECT _extra FROM ${T.group} WHERE _chatMid=?`, [chatId]);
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

  private squareMembers(chatId: string, type: ChatType, add: (id: string, name: string) => MemberDraft): boolean {
    const sqRows = this.safeAll(
      type === 'thread' ? `SELECT _squareMid FROM ${T.squareThread} WHERE _threadMid=?` : `SELECT _squareMid FROM ${T.square} WHERE _squareChatMid=?`,
      [chatId],
    );
    const square = sqRows.length > 0 ? colText(sqRows[sqRows.length - 1]._squareMid) : '';
    if (!square) return false;
    let found = false;
    for (const row of this.safeAll(`SELECT _squareMemberMid, _displayName, _role, _membershipState FROM ${T.squareMember} WHERE _squareMid=?`, [square])) {
      found = true;
      const member = add(colText(row._squareMemberMid), colText(row._displayName));
      member.role = codeName(SQUARE_ROLES, 'role_', colInt(row._role));
      member.state = codeName(SQUARE_STATES, 'state_', colInt(row._membershipState));
    }
    return found;
  }

  stats(chatArg: string, opts: { by?: string; sinceTs?: number; untilTs?: number; limit?: number; includeEvents?: boolean } = {}): StatsResult {
    const by = opts.by ?? 'sender';
    if (!(STATS_GROUPINGS as readonly string[]).includes(by)) {
      throw new LineError('INVALID_ARGUMENT', `invalid by: ${by} (valid: ${STATS_GROUPINGS.join(', ')})`);
    }
    const has: HasColumn = (c) => this.messageColumns().has(c);
    const keyExpr: Record<(typeof STATS_GROUPINGS)[number], string> = {
      sender: '_from',
      day: `strftime('%Y-%m-%d', _createdTime/1000, 'unixepoch', 'localtime')`,
      hour: `CAST(strftime('%H', _createdTime/1000, 'unixepoch', 'localtime') AS INTEGER)`,
      type: `CASE WHEN ${unsentSql(has)} THEN -2 WHEN ${eventSql(has)} THEN -1 ELSE _contentType END`,
    };
    const key = keyExpr[by as (typeof STATS_GROUPINGS)[number]];
    const chat = this.resolveChatInfo(chatArg);
    const where = ['_chatId=?'];
    const params: unknown[] = [chat.chat_id];
    if (opts.sinceTs) {
      where.push('_createdTime>=?');
      params.push(opts.sinceTs * 1000);
    }
    if (opts.untilTs) {
      where.push('_createdTime<=?');
      params.push(opts.untilTs * 1000 + 999);
    }
    if (!opts.includeEvents) where.push(plainKindSql(has));
    const clause = where.join(' AND ');
    const rows = this.safeAll(`SELECT ${key} AS k, count(*) AS c, min(_createdTime) AS mn, max(_createdTime) AS mx FROM ${T.message} WHERE ${clause} GROUP BY k`, params);
    const contactMap = this.contactsMap();
    const own = this.ownMids();
    const groups: StatsGroup[] = [];
    let total = 0;
    let first = 0;
    let last = 0;
    for (const row of rows) {
      const count = colInt(row.c);
      const mn = colInt(row.mn);
      const mx = colInt(row.mx);
      groups.push({ ...this.statsKey(by, row.k, contactMap, own), count, first_sent_at: tsToIso(mn), last_sent_at: tsToIso(mx) });
      total += count;
      if (first === 0 || mn < first) first = mn;
      last = Math.max(last, mx);
    }
    const groupCount = groups.length;
    if (by === 'sender') this.statsSenderNames(groups, clause, params, has, contactMap);
    sortStatsGroups(groups, by);
    const limit = saneLimit(opts.limit, DEFAULT_STATS_LIMIT);
    let shown = groups;
    if (by !== 'hour' && groups.length > limit) shown = by === 'day' ? groups.slice(groups.length - limit) : groups.slice(0, limit);
    const firstAt = tsToIso(first);
    const lastAt = tsToIso(last);
    return {
      chat_id: chat.chat_id,
      chat_name: chat.name,
      chat_type: chat.type,
      by,
      include_events: opts.includeEvents ?? false,
      total,
      ...(firstAt ? { first_sent_at: firstAt } : {}),
      ...(lastAt ? { last_sent_at: lastAt } : {}),
      group_count: groupCount,
      groups: shown,
    };
  }

  private statsKey(by: string, key: unknown, contacts: Map<string, string>, own: Set<string>): Partial<StatsGroup> {
    if (by === 'sender') {
      const id = colText(key);
      return {
        ...(id ? { sender_id: id } : {}),
        sender: contacts.get(id) || id || '(system)',
        ...(id && own.has(id) ? { from_me: true } : {}),
      };
    }
    if (by === 'day') {
      const day = colText(key);
      return day ? { day } : {};
    }
    if (by === 'hour') return { hour: colInt(key) };
    const type = statsTypeName(colInt(key));
    return type ? { type } : {};
  }

  private statsSenderNames(groups: StatsGroup[], clause: string, params: unknown[], has: HasColumn, contacts: Map<string, string>): void {
    const unknown = new Map<string, StatsGroup>();
    for (const group of groups) {
      if (group.sender_id && group.sender === group.sender_id) unknown.set(group.sender_id, group);
    }
    if (unknown.size === 0 || (!has('_contentInfo') && !has('_eventInfo'))) return;
    const ci = has('_contentInfo') ? '_contentInfo' : "'' AS _contentInfo";
    const ev = has('_eventInfo') ? '_eventInfo' : "'' AS _eventInfo";
    const ids = [...unknown.keys()];
    for (const row of this.safeAll(
      `SELECT _from, max(_createdTime), ${ci}, ${ev} FROM ${T.message} WHERE ${clause} AND _from IN (${ids.map(() => '?').join(',')}) GROUP BY _from`,
      [...params, ...ids],
    )) {
      const id = colText(row._from);
      const group = unknown.get(id);
      if (group) group.sender = displaySender(contacts, id, colText(row._contentInfo), colText(row._eventInfo));
    }
  }

  findFile(opts: FindFileOptions = {}): FileHit[] {
    const maps = this.nameMaps();
    const contactMap = this.contactsMap();
    const own = this.ownMids();
    const has: HasColumn = (c) => this.messageColumns().has(c);
    const where = ['_contentType=?', `NOT ${unsentSql(has)}`];
    const params: unknown[] = [14];
    const chatId = opts.chat ? this.resolveChatId(opts.chat) : opts.chatId;
    if (chatId) {
      where.push('_chatId=?');
      params.push(chatId);
    } else if (opts.chatType) {
      const ids = this.chatIdsOfType(opts.chatType, maps);
      if (ids.length === 0) return [];
      where.push(`_chatId IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
    const senders = opts.from ? this.resolveSenders(opts.from) : opts.senderMids;
    if (senders) {
      where.push(senders.length > 0 ? `_from IN (${senders.map(() => '?').join(',')})` : '0');
      params.push(...senders);
    }
    if (opts.sinceTs) {
      where.push('_createdTime>=?');
      params.push(opts.sinceTs * 1000);
    }
    if (opts.untilTs) {
      where.push('_createdTime<=?');
      params.push(opts.untilTs * 1000 + 999);
    }
    const limit = saneLimit(opts.limit, DEFAULT_FIND_FILE_LIMIT);
    const order = opts.order === 'asc' ? 'ASC' : 'DESC';
    const rows = this.safeAll(`SELECT * FROM ${T.message} WHERE ${where.join(' AND ')} ORDER BY _createdTime ${order}`, params);
    const query = foldString(goTrimSpace(opts.query ?? ''));
    const ext = foldString(goTrimSpace(opts.ext ?? '').replace(/^\./, ''));
    const nowMs = Date.now();
    let searchDirs: string[] | undefined;
    const out: FileHit[] = [];
    for (const row of rows) {
      if (out.length >= limit) break;
      const contentInfo = colText(row._contentInfo);
      const metadata = colText(row._contentMetadata);
      const name = fileNameOf(contentInfo, metadata, colText(row._text));
      if (!name) continue;
      const lname = foldString(name);
      if (query && !lname.includes(query)) continue;
      if (ext && !lname.endsWith(`.${ext}`)) continue;
      const meta = parseMeta(metadata);
      const from = colText(row._from);
      const rowChat = colText(row._chatId);
      const info = resolveChat(rowChat, maps);
      const fileSize = metaNumber(meta, 'FILE_SIZE');
      const sentMs = colInt(row._createdTime);
      const sentAt = tsToIso(sentMs);
      const expires = metaNumber(meta, 'FILE_EXPIRE_TIMESTAMP');
      const expiresAt = expires === null ? '' : tsToIso(expires);
      let localPath = '';
      let probablePath = '';
      if (opts.localSearch) {
        const ci = parseMeta(contentInfo);
        localPath = downloadedPath(metaString(ci, 'downloadedPath'), metaNumber(ci, 'downloadedFileSize'), fileSize) ?? '';
        if (!localPath && fileSize !== null) probablePath = probableLocalPath(name, fileSize, (searchDirs ??= localSearchDirs())) ?? '';
      }
      out.push(setRowMs({
        chat_id: rowChat,
        chat_name: info.name,
        chat_type: info.type,
        sender: displaySender(contactMap, from, contentInfo, ''),
        ...(from ? { sender_id: from } : {}),
        filename: name,
        ...(fileSize !== null ? { file_size: fileSize } : {}),
        ...(sentAt ? { sent_at: sentAt } : {}),
        ...(expiresAt ? { expires_at: expiresAt } : {}),
        expired: expires !== null && nowMs > expires,
        ...(e2eeMarked(meta.e2eeMark) ? { e2ee: true } : {}),
        ...(from && own.has(from) ? { from_me: true } : {}),
        id: colText(row._id),
        ...(localPath ? { local_path: localPath } : {}),
        ...(probablePath ? { probable_local_path: probablePath } : {}),
      }, sentMs));
    }
    return out;
  }

  status(): LineStatus {
    const lastMessage = this.tableColumns(T.chat).has('_lastMessage') ? '_lastMessage' : 'NULL';
    const lastMissing = this.messageColumns().has('_id')
      ? `lid<>'' AND NOT EXISTS(SELECT 1 FROM ${T.message} m WHERE m._id=x.lid)`
      : '0';
    const rows = this.safeAll(
      `SELECT _id, max(coalesce(_lastUpdatedTime,0), lct) AS activity, ${lastMissing} AS missing,
        coalesce((SELECT max(_createdTime) FROM ${T.message} m WHERE m._chatId=x._id),0) AS newest,
        coalesce((SELECT min(_createdTime) FROM ${T.message} m WHERE m._chatId=x._id),0) AS oldest
      FROM (SELECT _id, _lastUpdatedTime,
        CASE WHEN json_valid(${lastMessage}) THEN coalesce(json_extract(${lastMessage},'$.id'),'') ELSE '' END AS lid,
        CASE WHEN json_valid(${lastMessage}) THEN coalesce(json_extract(${lastMessage},'$.createdTime'),0) ELSE 0 END AS lct
        FROM ${T.chat}) x
      ORDER BY 2 DESC`,
    );
    const hidden = new Map<string, boolean>();
    for (const row of this.safeAll(`SELECT _id, _hidden FROM ${T.chatOption}`)) hidden.set(colText(row._id), colInt(row._hidden) === 1);
    let newest = 0;
    let oldest = 0;
    let staleCount = 0;
    const staleIds: string[] = [];
    for (const row of rows) {
      const chatId = colText(row._id);
      const newestStored = colInt(row.newest);
      const oldestStored = colInt(row.oldest);
      newest = Math.max(newest, newestStored);
      if (oldestStored !== 0 && (oldest === 0 || oldestStored < oldest)) oldest = oldestStored;
      const stale = colInt(row.missing) !== 0 || colInt(row.activity) > newestStored + STALE_SLACK_MS;
      if (!stale || hidden.get(chatId) || chatId.startsWith('t')) continue;
      staleCount++;
      if (staleIds.length < MAX_STALE_IDS) staleIds.push(chatId);
    }
    const newestAt = tsToIso(newest);
    const oldestAt = tsToIso(oldest);
    return {
      ...(newestAt ? { newest_message_at: newestAt } : {}),
      ...(oldestAt ? { oldest_message_at: oldestAt } : {}),
      stale_chats: { count: staleCount, chat_ids: staleIds },
    };
  }

  myMid(): string {
    const row = this.safeGet(`SELECT _mid FROM ${T.profile} LIMIT 1`);
    const mid = row ? String(row._mid ?? '') : '';
    if (!mid) throw new LineError('DB_UNREADABLE', 'own account id not found');
    return mid;
  }

  displayNameOf(mid: string): string {
    const name = this.contactsMap().get(mid);
    return name && name !== mid ? name : mid;
  }

  contactWarning(chatId: string): string {
    const row = this.safeGet(`SELECT _status FROM ${T.contact} WHERE _mid=?`, [chatId]);
    if (!row) return `recipient ${chatId} is not in your contacts; make sure this is the intended person`;
    const status = Number(row._status);
    if (status !== 1) return `recipient ${chatId} is in your contacts but not as a friend (status ${status}); make sure this is the intended person`;
    return '';
  }

  ownIds(): ReadonlySet<string> {
    return this.ownMids();
  }

  sendKeyRows(chatId: string): { found: boolean; enabled: boolean; publicKeys: string; keychain: string } {
    const row = this.safeGet(`SELECT _publicKeys, _e2eeEnabled FROM ${T.chatKeys} WHERE _chatId=?`, [chatId]);
    const chain = this.safeGet(`SELECT _e2eeKeyChain FROM ${T.myKeyChain}`);
    return {
      found: row !== undefined,
      enabled: row === undefined || Number(row._e2eeEnabled) !== 0,
      publicKeys: colText(row?._publicKeys),
      keychain: colText(chain?._e2eeKeyChain),
    };
  }

  channelTokenRows(): NativeChannelToken[] {
    const rows = this.safeAll(
      `SELECT CAST(_channelId AS TEXT) AS id, coalesce(_channelAccessToken,'') AS token, coalesce(_expiration,0) AS exp FROM ${T.channelToken}`,
    );
    return rows.map((row) => ({ channelId: colText(row.id), accessToken: colText(row.token), expiration: colInt(row.exp) }));
  }

  joinedMembers(chatId: string): Map<string, MentionTarget> | null {
    const contacts = this.contactsMap();
    const { ownName } = this.nameMaps();
    const drafts: MemberDraft[] = [];
    const found = this.groupMembers(chatId, (id, name) => {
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

  ownReactionCode(messageId: string, own: ReadonlySet<string>): number | undefined {
    const cols = ['_reactionStatus', '_reactions'].filter((c) => this.messageColumns().has(c));
    if (cols.length === 0) return undefined;
    const row = this.safeGet(`SELECT ${cols.join(', ')} FROM ${T.message} WHERE _id=?`, [messageId]);
    return row ? ownReaction(colText(row._reactionStatus), colText(row._reactions), own) : undefined;
  }

  isUnsent(messageId: string): boolean {
    return Number(this.safeGet(`SELECT _attribute FROM ${T.message} WHERE _id=?`, [messageId])?._attribute ?? 0) === 1;
  }

  storedMessage(messageId: string): ParsedMessage | undefined {
    const row = this.safeGet(`SELECT * FROM ${T.message} WHERE _id=?`, [messageId]);
    return row ? parseMessageRow(row as MessageRow, this.contactsMap(), this.ownMids()) : undefined;
  }

  findSentMessageIds(chatId: string, sinceMs: number, ownIds: ReadonlySet<string>, serverID: string, text: string, relatedId = '', oid = ''): Set<string> {
    const out = new Set<string>();
    const cols = ['_id', '_from', '_text', ...(relatedId ? ['_relatedMessageId'] : []), ...(oid ? ['_contentMetadata'] : [])].join(', ');
    for (const row of this.safeAll(`SELECT ${cols} FROM ${T.message} WHERE _chatId=? AND _createdTime>=?`, [chatId, sinceMs])) {
      const from = String(row._from ?? '');
      if (!ownIds.has(from)) continue;
      if (relatedId && String(row._relatedMessageId ?? '') !== relatedId) continue;
      const id = String(row._id ?? '');
      const hit = serverID
        ? id === serverID
        : oid
          ? metaString(parseMeta(row._contentMetadata as string | null | undefined), 'OID') === oid
          : String(row._text ?? '') === text;
      if (hit) out.add(id);
    }
    return out;
  }

  storedFileExpire(chatId: string, oid: string): number {
    for (const row of this.safeAll(`SELECT COALESCE(_contentMetadata, '') AS m FROM ${T.message} WHERE _chatId=? AND _contentMetadata LIKE ?`, [chatId, `%${oid}%`])) {
      const meta = parseMeta(row.m as string);
      if (metaString(meta, 'OID') !== oid) continue;
      const raw = metaString(meta, 'FILE_EXPIRE_TIMESTAMP');
      if (/^[+-]?\d+$/.test(raw)) return Number(raw);
    }
    return 0;
  }

  serverSettings(): string {
    const row = this.safeGet(`SELECT CAST(_value AS TEXT) AS v FROM _setting WHERE _key = 'setting'`);
    return typeof row?.v === 'string' ? row.v : '';
  }

  resolveSenders(from: string): string[] {
    return resolveSenderMids(from, this.senderLookup());
  }

  private senderLookup(): SenderLookup {
    const has: HasColumn = (column) => this.messageColumns().has(column);
    const marks = (ids: readonly string[]): string => ids.map(() => '?').join(',');
    return {
      own: this.ownMids(),
      people: () => this.loadPeople(),
      hasSent: (id) => this.safeGet(`SELECT 1 AS x FROM ${T.message} WHERE _from=? LIMIT 1`, [id]) !== undefined,
      activity: (ids) => {
        const out = new Map<string, { ms: number; chat: string }>();
        const rows = this.safeAll(
          `SELECT _from, max(_createdTime) AS t, _chatId FROM ${T.message} WHERE _from IN (${marks(ids)}) AND ${plainKindSql(has)} GROUP BY _from`,
          [...ids],
        );
        for (const row of rows) out.set(String(row._from), { ms: Number(row.t) || 0, chat: String(row._chatId ?? '') });
        return out;
      },
      withChat: (ids) => new Set(this.safeAll(`SELECT _id FROM ${T.chat} WHERE _id IN (${marks(ids)})`, [...ids]).map((row) => String(row._id))),
    };
  }

  searchMessages(opts: SearchOptions = {}): MessageHit[] {
    const limit = saneLimit(opts.limit, 50);
    const maps = this.nameMaps();
    const has: HasColumn = (column) => this.messageColumns().has(column);
    const where: string[] = [];
    const params: unknown[] = [];
    const query = (opts.query ?? '').trim();
    if (query) {
      const terms = searchTerms(query);
      if (terms.length === 0) throw new LineError('INVALID_ARGUMENT', `search text has no words: ${query}`);
      if (opts.contentType === 'unsent') {
        throw new LineError('INVALID_ARGUMENT', 'unsent messages have no text to search; use type: unsent without text');
      }
      this.ensureMatchFn();
      where.push(`${MATCH_FN}(${visibleSql(has)}, ?)`);
      params.push(terms.join('\x1f'));
    }
    if (opts.contentType) {
      const filter = typeFilter(opts.contentType, has);
      if (!filter) {
        throw new LineError('INVALID_ARGUMENT', `invalid type: ${opts.contentType} (valid: ${[...SEARCH_TYPE_NAMES, 'type_N'].join(', ')})`);
      }
      where.push(filter.clause);
      params.push(...filter.params);
    }
    const senders = opts.from ? this.resolveSenders(opts.from) : opts.senderMids;
    if (senders) {
      where.push(senders.length > 0 ? `_from IN (${senders.map(() => '?').join(',')})` : '0');
      params.push(...senders);
    }
    const chatId = opts.chat ? this.resolveChatId(opts.chat) : opts.chatId;
    if (chatId) {
      where.push('_chatId=?');
      params.push(chatId);
    } else if (opts.chatType) {
      const ids = this.chatIdsOfType(opts.chatType, maps);
      if (ids.length === 0) return [];
      where.push(`_chatId IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
    if (opts.sinceTs) {
      where.push('_createdTime>=?');
      params.push(opts.sinceTs * 1000);
    }
    if (opts.untilTs) {
      where.push('_createdTime<=?');
      params.push(opts.untilTs * 1000 + 999);
    }
    if (opts.excludeOfficial && maps.official.size > 0) {
      const officials = [...maps.official];
      where.push(`_chatId NOT IN (${officials.map(() => '?').join(',')})`);
      params.push(...officials);
    }
    const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const direction = opts.order === 'asc' ? 'ASC' : 'DESC';
    const rows = this.safeAll(
      `SELECT * FROM ${T.message} ${clause} ORDER BY _createdTime ${direction} LIMIT ?`,
      [...params, limit],
    );
    const parse = this.rowParser();
    return rows.map((row) => {
      const chatId = String(row._chatId ?? '');
      const { name, type } = resolveChat(chatId, maps);
      return setRowMs({ chat_id: chatId, chat_name: name, chat_type: type, ...parse(row) }, Number(row._createdTime) || 0);
    });
  }

  private chatIdsOfType(chatType: string, maps: NameMaps): string[] {
    const rows = this.safeAll(`SELECT _id FROM ${T.chat}`);
    return rows.map((row) => String(row._id)).filter((id) => resolveChat(id, maps).type === chatType);
  }

  getUnread(opts?: { limitChats?: number; includeOfficial?: boolean; perChatLimit?: number }): UnreadChat[] {
    const limitChats = saneLimit(opts?.limitChats, 50);
    const perChatLimit = saneLimit(opts?.perChatLimit, 200);
    const maps = this.nameMaps();
    const contactMap = this.contactsMap();
    const official = opts?.includeOfficial ? new Set<string>() : maps.official;
    const rows = this.safeAll(
      `SELECT _id, _unreadCount, _lastUpdatedTime FROM ${T.chat} WHERE _unreadCount>0 ORDER BY _lastUpdatedTime DESC`,
    );
    const out: UnreadChat[] = [];
    for (const row of rows) {
      const chatId = String(row._id);
      if (official.has(chatId)) continue;
      const { name, type } = resolveChat(chatId, maps);
      const unread = Number(row._unreadCount) || 0;
      const { messages, available } = this.unreadMessages(chatId, unread, contactMap, perChatLimit);
      out.push({
        chat_id: chatId,
        name,
        type,
        unread_count: unread,
        available_count: available,
        missing_count: Math.max(0, unread - available),
        fully_synced: available >= unread,
        messages,
      });
      if (out.length >= limitChats) break;
    }
    return out;
  }

  private unreadMessages(
    chatId: string,
    unreadCount: number,
    contactMap: Map<string, string>,
    limit: number,
  ): { messages: ParsedMessage[]; available: number } {
    if (unreadCount <= 0) return { messages: [], available: 0 };
    const presentTotal = Number(this.safeGet(`SELECT count(*) c FROM ${T.message} WHERE _chatId=?`, [chatId])?.c ?? 0);
    const available = Math.min(unreadCount, presentTotal);
    if (available === 0) return { messages: [], available: 0 };
    const rows = this.safeAll(`SELECT * FROM ${T.message} WHERE _chatId=? ORDER BY _createdTime DESC LIMIT ?`, [
      chatId,
      Math.min(unreadCount, limit),
    ]);
    rows.reverse();
    const own = this.ownMids();
    return { messages: rows.map((row) => parseMessageRow(row as MessageRow, contactMap, own)), available };
  }

  getContacts(query = ''): ContactSummary[] {
    return this.listContacts({ query, limit: MAX_LIMIT }).contacts;
  }

  listContacts(opts: { query?: string; limit?: number; includeMembers?: boolean }): ContactList {
    const text = (value: unknown): string => (value == null ? '' : String(value));
    const has: HasColumn = (column) => this.messageColumns().has(column);
    return listContactRows(opts, {
      own: this.ownMids(),
      official: this.nameMaps().official,
      chatActivity: new Map(this.loadChatRows().map((row) => [row.summary.chat_id, row.activityMs])),
      profile: this.safeAll(`SELECT _mid, _displayName FROM ${T.profile}`).map((row) => ({ mid: text(row._mid), name: text(row._displayName) })),
      friends: new Set(this.safeAll(`SELECT _mid FROM ${T.contact} WHERE _status IN (1, 2)`).map((row) => text(row._mid))),
      contacts: this.safeAll(`SELECT _mid, _displayName, _displayNameOverridden FROM ${T.contact} WHERE _mid<>''`)
        .map((row) => ({ mid: text(row._mid), name: text(row._displayName), nick: text(row._displayNameOverridden) })),
      members: () => {
        const communities = new Map(this.safeAll(`SELECT _mid, _name FROM ${T.squareCommunity}`).map((row) => [text(row._mid), text(row._name)]));
        return this.safeAll(`SELECT _squareMemberMid, _displayName, _squareMid FROM ${T.squareMember}`).map((row) => ({
          mid: text(row._squareMemberMid),
          name: text(row._displayName),
          community: communities.get(text(row._squareMid)) || text(row._squareMid),
        }));
      },
      lastSent: () => new Map(
        this.safeAll(`SELECT _from, max(_createdTime) AS t FROM ${T.message} WHERE ${plainKindSql(has)} GROUP BY _from`)
          .map((row) => [text(row._from), Number(row.t) || 0]),
      ),
    });
  }

  mediaSource() {
    const maps = this.nameMaps();
    return {
      all: (sql: string, params?: unknown[]) => this.safeAll(sql, params),
      hasColumn: (column: string) => this.messageColumns().has(column),
      chatName: (chatId: string) => resolveChat(chatId, maps).name,
      chatType: (chatId: string) => resolveChat(chatId, maps).type,
      contacts: this.contactsMap(),
      ownMids: this.ownMids(),
      resolveChatId: (arg: string) => this.resolveChatId(arg),
    };
  }
}
