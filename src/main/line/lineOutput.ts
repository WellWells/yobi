import { keepRowMs, MESSAGE_KEY_ORDER } from './schema';

const SEARCH_HIT_LEAD = ['chat_id', 'chat_name', 'chat_type'] as const;

export function orderKeys<T extends object>(row: T, order: readonly string[]): T {
  const source = row as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of order) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && !(key in out)) out[key] = value;
  }
  return keepRowMs(out as T, row);
}

export function orderMessage<T extends object>(message: T): T {
  return orderKeys(message, MESSAGE_KEY_ORDER);
}

export function orderSearchHit<T extends object>(hit: T): T {
  return orderKeys(hit, [...SEARCH_HIT_LEAD, ...MESSAGE_KEY_ORDER]);
}

const HIT_CHAT_FIELDS: readonly string[] = ['account', ...SEARCH_HIT_LEAD];

export const FLAT_HITS_ARG = '__yobi_flat_hits';

export function groupHitsByChat(hits: readonly object[]): object[] {
  const chats = new Map<string, Record<string, unknown> & { messages: object[] }>();
  for (const hit of hits) {
    const source = hit as Record<string, unknown>;
    const key = JSON.stringify([source.account ?? '', source.chat_id]);
    let chat = chats.get(key);
    if (!chat) {
      const lead = Object.fromEntries(HIT_CHAT_FIELDS.filter((field) => source[field] !== undefined).map((field) => [field, source[field]]));
      chat = { ...lead, messages: [] };
      chats.set(key, chat);
    }
    chat.messages.push(Object.fromEntries(Object.entries(source).filter(([field]) => !HIT_CHAT_FIELDS.includes(field))));
  }
  return [...chats.values()];
}

interface SenderRow {
  sender: string;
  sender_id?: string;
}

interface MessageRow {
  id?: string;
  reply_to?: string;
}

function without<T extends object>(row: T, key: string): T {
  if (!(key in row)) return row;
  const copy = { ...row } as Record<string, unknown>;
  delete copy[key];
  return keepRowMs(copy as T, row);
}

function sharedSenderNames(rows: readonly SenderRow[]): Set<string> {
  const first = new Map<string, string>();
  const shared = new Set<string>();
  for (const row of rows) {
    const id = row.sender_id ?? '';
    const seen = first.get(row.sender);
    if (seen === undefined) first.set(row.sender, id);
    else if (seen !== id) shared.add(row.sender);
  }
  return shared;
}

export function dropSenderIds<T extends SenderRow>(rows: readonly T[], ids: boolean, scope: readonly SenderRow[] = rows): T[] {
  if (ids) return [...rows];
  const shared = sharedSenderNames(scope);
  return rows.map((row) => (shared.has(row.sender) ? row : without(row, 'sender_id')));
}

function repliedIds(groups: readonly (readonly MessageRow[])[]): Set<string> {
  const replied = new Set<string>();
  for (const group of groups) {
    for (const message of group) {
      if (message.reply_to) replied.add(message.reply_to);
    }
  }
  return replied;
}

export function dropMessageIds<T extends MessageRow>(groups: readonly (readonly T[])[], ids: boolean): T[][] {
  if (ids) return groups.map((group) => [...group]);
  const replied = repliedIds(groups);
  return groups.map((group) => group.map((message) => (message.id && replied.has(message.id) ? message : without(message, 'id'))));
}

export function shapeReadMessages<T extends SenderRow & MessageRow>(
  messages: readonly T[], ids: boolean, keep: { senderIds?: boolean; messageIds?: boolean } = {},
): T[] {
  return dropMessageIds([dropSenderIds(messages, ids || keep.senderIds === true)], ids || keep.messageIds === true)[0].map(orderMessage);
}

export function shapeAroundMessages<T extends SenderRow>(messages: readonly T[], ids: boolean): T[] {
  return dropSenderIds(messages, ids).map(orderMessage);
}

export function shapeSearchHits<T extends SenderRow>(hits: readonly T[], ids: boolean): T[] {
  return dropSenderIds(hits, ids).map(orderSearchHit);
}

export function shapeUnreadChats<C extends { messages: (SenderRow & MessageRow)[] }>(
  chats: readonly C[], ids: boolean, order: (chat: C) => C = (chat) => chat,
): C[] {
  const all = chats.flatMap((chat) => chat.messages);
  const bySender = chats.map((chat) => dropSenderIds(chat.messages, ids, all));
  const byId = dropMessageIds(bySender, ids);
  return chats.map((chat, i) => keepRowMs(order({ ...chat, messages: byId[i].map(orderMessage) }), chat));
}
