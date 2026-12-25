import type { ChatType, MessageRow, NameMaps, ParsedMessage } from './schema';
import { parseEventInfo, parseMeta, storedName } from './lineMessageParts';
import type { ThreadRoot } from './lineThreadMark';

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
  folder?: string;
}

export function colText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

export function colInt(value: unknown): number {
  return Math.trunc(Number(value)) || 0;
}

export function goCompare(a: string, b: string): number {
  if (a === b) return 0;
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

export function displaySender(contacts: Map<string, string>, mid: string, contentInfo: string, eventJson: string): string {
  const known = contacts.get(mid) || mid;
  if (known !== mid) return known;
  return storedName(mid, parseMeta(contentInfo), parseEventInfo(eventJson)) || mid;
}

export interface ReaderAccess {
  all(sql: string, params?: unknown[]): Record<string, unknown>[];
  get(sql: string, params?: unknown[]): Record<string, unknown> | undefined;
  columns(table: string): Set<string>;
  nameMaps(): NameMaps;
  contacts(): Map<string, string>;
  ownMids(): Set<string>;
  threadRoots(): Map<string, ThreadRoot>;
  message(row: MessageRow): ParsedMessage;
  parser(): (row: Record<string, unknown>) => ParsedMessage;
}
