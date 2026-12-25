import {
  buildContactsMap,
  buildNameMaps,
  fileNameOf,
  MAX_LIMIT,
  ownMidsOf,
  parseMessageRow,
  resolveChat,
  saneLimit,
  setRowMs,
  tsToIso,
  unixMs,
  type ChatType,
  type MessageRow,
  type NameMaps,
  type ParsedMessage,
} from './schema';
import {
  foldString, MATCH_FN, mentionFilter, plainKindSql, registerLineMatch, SEARCH_TYPE_NAMES, searchTerms, typeFilter, unsentSql, visibleSql, type HasColumn,
} from './lineSearchSql';
import { listContacts as listContactRows, type ContactList, type ContactSummary } from './lineContacts';
import { isChatIdPrefix, isPersonIn, pickChat, senderMids as resolveSenderMids, type Person, type SenderLookup } from './lineIdentity';
import { downloadedPath, localSearchDirs, probableLocalPath } from './lineLocalFile';
import { goTrimSpace, metaNumber, metaString, parseMeta } from './lineMessageParts';
import { LineError } from './errors';
import type { MentionTarget } from './lineMention';
import type { NativeChannelToken } from './nativeContract';
import { FOLDERS_SQL, parseFolders, pickFolder, type ChatFolder } from './lineFolders';
import { ownReaction } from './lineReactions';
import { hasReceipts, markReceipts, parseMemberHistory, type MemberHistory } from './lineReceipts';
import { markThreadRoot, THREAD_ROOTS_SQL, threadRootsOf, type ThreadRoot } from './lineThreadMark';
import { colInt, colText, displaySender, type ChatSummary, type ReaderAccess } from './readerAccess';
import { chatMembers, joinedMembers, type MemberList } from './lineMembers';
import { chatStats, type StatsOptions, type StatsResult } from './lineStats';

export type { ChatSummary, ReaderAccess } from './readerAccess';
export { DEFAULT_MEMBERS_LIMIT } from './lineMembers';
export type { Member, MemberList } from './lineMembers';
export { DEFAULT_STATS_LIMIT, STATS_GROUPINGS } from './lineStats';
export type { StatsGroup, StatsResult } from './lineStats';

const MISSING_SCHEMA = /no such (table|column)/i;
const LOCKED = /database is (locked|busy)|\bSQLITE_BUSY\b/i;

export interface Queryable {
  all(sql: string, params?: unknown[]): Record<string, unknown>[];
  get(sql: string, params?: unknown[]): Record<string, unknown> | undefined;
  register(name: string, fn: (...args: unknown[]) => unknown): void;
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
  messages?: number;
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
  mention?: string;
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

function e2eeMarked(mark: unknown): boolean {
  if (typeof mark === 'number') return mark !== 0;
  if (typeof mark === 'string') return mark !== '' && mark !== '0';
  return false;
}

export const DEFAULT_FIND_FILE_LIMIT = 200;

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

export class LineReader {
  private cachedMaps: Cached<NameMaps> | null = null;
  private cachedContacts: Cached<Map<string, string>> | null = null;
  private cachedOwnMids: Cached<Set<string>> | null = null;
  private cachedRoots: Cached<Map<string, ThreadRoot>> | null = null;
  private cachedPackages: Cached<Map<string, string>> | null = null;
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

  private stickerPackages(): Map<string, string> {
    const hit = this.fresh(this.cachedPackages);
    if (hit) return hit;
    const value = new Map(this.safeAll('SELECT _id, _name FROM _stickerProductNew').map((row) => [colText(row._id), colText(row._name)]));
    this.cachedPackages = { at: Date.now(), value };
    return value;
  }

  private messageParser(): (row: MessageRow) => ParsedMessage {
    const contactMap = this.contactsMap();
    const own = this.ownMids();
    return (row) => {
      const msg = parseMessageRow(row, contactMap, own);
      const pack = msg.sticker?.package_id ? this.stickerPackages().get(msg.sticker.package_id) : undefined;
      if (msg.sticker && pack) msg.sticker.package = pack;
      return msg;
    };
  }

  private rowParser(): (row: Record<string, unknown>) => ParsedMessage {
    const parse = this.messageParser();
    const own = this.ownMids();
    const roots = this.threadRoots();
    const history = new Map<string, MemberHistory>();
    const historyOf = (chatId: string): MemberHistory => {
      let found = history.get(chatId);
      if (!found) {
        found = parseMemberHistory(colText(this.safeGet(`SELECT _memberHistory FROM ${T.chat} WHERE _id=?`, [chatId])?._memberHistory));
        history.set(chatId, found);
      }
      return found;
    };
    return (row) => {
      const msg = parse(row as MessageRow);
      const chatId = colText(row._chatId);
      if (chatId.startsWith('t')) msg.thread_id = chatId;
      else markThreadRoot(msg, roots);
      if (hasReceipts(msg, chatId)) markReceipts(msg, chatId, unixMs(colInt(row._createdTime)), historyOf(chatId), own);
      return msg;
    };
  }

  private source(): Pick<ReaderAccess, 'all' | 'columns' | 'nameMaps' | 'contacts' | 'ownMids'> {
    return {
      all: (sql, params) => this.safeAll(sql, params),
      columns: (table) => this.tableColumns(table),
      nameMaps: () => this.nameMaps(),
      contacts: () => this.contactsMap(),
      ownMids: () => this.ownMids(),
    };
  }

  access(): ReaderAccess {
    return {
      ...this.source(),
      get: (sql, params) => this.safeGet(sql, params),
      threadRoots: () => this.threadRoots(),
      message: this.messageParser(),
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

  private folders(): ChatFolder[] {
    return parseFolders(colText(this.safeGet(FOLDERS_SQL)?._value));
  }

  listChats(opts?: { query?: string; chatType?: string; folder?: string; limit?: number }): ChatSummary[] {
    const all = this.folders();
    const folders = opts?.folder ? [pickFolder(all, opts.folder)] : all;
    const folderOf = new Map(folders.flatMap((f) => f.chats.map((id) => [id, f.name] as const)));
    const limit = saneLimit(opts?.limit, 50);
    const raw = opts?.query ?? '';
    const low = raw.trim().toLowerCase();
    const idPrefix = isChatIdPrefix(low);
    const out: ChatSummary[] = [];
    for (const { summary, alt } of this.loadChatRows()) {
      if (out.length >= limit) break;
      if (opts?.chatType && summary.type !== opts.chatType) continue;
      const folder = folderOf.get(summary.chat_id);
      if (opts?.folder && folder === undefined) continue;
      if (
        low && summary.chat_id !== raw && !(idPrefix && summary.chat_id.startsWith(low))
        && !summary.name.toLowerCase().includes(low) && !alt.toLowerCase().includes(low)
      ) continue;
      if (folder !== undefined) summary.folder = folder;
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
    const rows = this.loadChatRows();
    const id = arg.trim();
    const maps = this.nameMaps();
    const parent = maps.thread.get(id);
    if (parent && !rows.some((row) => row.summary.chat_id === id)) {
      return { chat_id: id, name: resolveChat(id, maps).name, type: 'thread', parent_chat_id: parent };
    }
    return pickChat(arg, rows, exactOnly, (needle) => isPersonIn(this.loadPeople(), needle)).summary;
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

  members(chatArg: string, limit?: number): MemberList {
    const chatIds = (): Set<string> => new Set(this.loadChatRows().map((row) => row.summary.chat_id));
    return chatMembers(this.source(), this.resolveChatInfo(chatArg), chatIds, limit);
  }

  stats(chatArg: string, opts: StatsOptions = {}): StatsResult {
    return chatStats(this.source(), (arg) => this.resolveChatInfo(arg), chatArg, opts);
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
    const messages = colInt(this.safeGet(`SELECT count(*) AS n FROM ${T.message}`)?.n);
    return {
      ...(messages ? { messages } : {}),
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
    return joinedMembers(this.source(), chatId);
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
    return row ? this.messageParser()(row as MessageRow) : undefined;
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
    if (opts.mention) {
      const everyone = opts.mention.trim() === 'all';
      const mids = everyone ? null : this.resolveSenders(opts.mention);
      if (mids?.length === 0) throw new LineError('SENDER_NOT_FOUND', "this account's own id is not stored here, so it cannot tell who you are; open LINE once, or call line_sync");
      const filter = mentionFilter(mids, mids !== null && this.ownMids().has(mids[0]), has);
      where.push(filter.clause);
      params.push(...filter.params);
    }
    const threads = maps.thread.size > 0;
    const chatId = opts.chat ? this.resolveChatId(opts.chat) : opts.chatId;
    if (chatId) {
      const withThreads = threads && chatId.startsWith('m');
      where.push(withThreads ? `(_chatId=? OR _chatId IN (SELECT _threadMid FROM ${T.squareThread} WHERE _chatMid=?))` : '_chatId=?');
      params.push(chatId, ...(withThreads ? [chatId] : []));
    } else if (opts.chatType) {
      const ids = this.chatIdsOfType(opts.chatType, maps);
      if (ids.length === 0) return [];
      const inTypes = `_chatId IN (${ids.map(() => '?').join(',')})`;
      where.push(threads && opts.chatType === 'open' ? `(${inTypes} OR _chatId IN (SELECT _threadMid FROM ${T.squareThread}))` : inTypes);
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
      const chatId = maps.thread.get(String(row._chatId ?? '')) || String(row._chatId ?? '');
      const { name, type } = resolveChat(chatId, maps);
      return setRowMs({ chat_id: chatId, chat_name: name, chat_type: type, ...parse(row) }, Number(row._createdTime) || 0);
    });
  }

  private chatIdsOfType(chatType: string, maps: NameMaps): string[] {
    const ids = this.safeAll(`SELECT _id FROM ${T.chat}`).map((row) => String(row._id)).filter((id) => resolveChat(id, maps).type === chatType);
    if (chatType !== 'thread') return ids;
    return [...new Set([...ids, ...[...maps.thread.keys()].sort()])];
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
