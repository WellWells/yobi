import type { LineSelfTargetOption } from '../../shared/types';
import type { LineReader } from '../line/reader';
import { MAX_LIMIT } from '../line/schema';
import { isLineDirectChat, isLineGroupChat } from './chats';

export type LineSelfTargetReader = Pick<LineReader, 'myMid' | 'listChats' | 'listContacts' | 'access'>;

export interface LineSelfTargetStore {
  openFresh: () => Promise<{ reader: LineSelfTargetReader; close: () => void }>;
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function keyRows(reader: LineSelfTargetReader): Map<string, boolean> {
  const rows = reader.access().all('SELECT _chatId, _e2eeEnabled FROM _chatE2EEPublicKeys');
  return new Map(rows.map((row) => [text(row._chatId), Number(row._e2eeEnabled) !== 0]));
}

function byKindThenActivity(a: LineSelfTargetOption, b: LineSelfTargetOption): number {
  if (a.type !== b.type) return a.type === 'group' ? -1 : 1;
  return (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '');
}

export function lineSelfTargets(reader: LineSelfTargetReader): LineSelfTargetOption[] {
  const ownMid = reader.myMid();
  const keys = keyRows(reader);
  const blocked = new Set(reader.access().all('SELECT _mid FROM _contact WHERE _status=2').map((row) => text(row._mid)));
  const out = new Map<string, LineSelfTargetOption>();
  const add = (id: string, name: string, type: 'group' | 'personal', lastMessageAt?: string): void => {
    if (!name || name === id || out.has(id) || keys.get(id) === false) return;
    out.set(id, { id, name, type, ...(lastMessageAt ? { lastMessageAt } : {}), sendable: keys.has(id) ? 'ready' : 'needsOpen' });
  };
  for (const chat of reader.listChats({ limit: MAX_LIMIT })) {
    if (chat.type === 'group' && isLineGroupChat(chat.chat_id)) add(chat.chat_id, chat.name, 'group', chat.last_message_at);
    else if (chat.type === 'personal' && isLineDirectChat(chat.chat_id) && chat.chat_id !== ownMid && !blocked.has(chat.chat_id)) {
      add(chat.chat_id, chat.name, 'personal', chat.last_message_at);
    }
  }
  for (const row of reader.access().all('SELECT _chatMid, _chatName FROM _groupChat')) {
    const id = text(row._chatMid);
    if (isLineGroupChat(id)) add(id, text(row._chatName).trim(), 'group');
  }
  const friends = new Set(reader.access().all('SELECT _mid FROM _contact WHERE _status=1').map((row) => text(row._mid)));
  for (const contact of reader.listContacts({ limit: MAX_LIMIT }).contacts) {
    const id = contact.contact_id;
    if (contact.type !== 'friend' || !friends.has(id) || id === ownMid || !isLineDirectChat(id)) continue;
    add(id, contact.display_name, 'personal');
  }
  return [...out.values()].sort(byKindThenActivity);
}

export async function listLineSelfTargets(store: LineSelfTargetStore): Promise<{ ownId: string; ownName: string; targets: LineSelfTargetOption[] }> {
  const { reader, close } = await store.openFresh();
  try {
    const ownId = reader.myMid();
    const own = reader.listContacts({ query: ownId, limit: 1 }).contacts[0];
    const ownName = own?.display_name && own.display_name !== ownId ? own.display_name : '';
    return { ownId, ownName, targets: lineSelfTargets(reader) };
  } finally {
    close();
  }
}

export async function findLineSelfTarget(store: LineSelfTargetStore, chatId: string): Promise<LineSelfTargetOption | null> {
  if (!isLineGroupChat(chatId) && !isLineDirectChat(chatId)) return null;
  const { targets } = await listLineSelfTargets(store);
  return targets.find((target) => target.id === chatId) ?? null;
}
