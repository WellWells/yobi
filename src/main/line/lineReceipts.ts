import { isObject, parseJson } from './lineMessageParts';
import { tsToIso, unixMs, type ParsedMessage } from './schema';

const READ = 55;

interface MemberEvent {
  type: number;
  at: number;
  message: bigint;
}

export type MemberHistory = ReadonlyMap<string, readonly MemberEvent[]>;

const LONG_NUMBER = /([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g;

function whole(value: unknown): bigint {
  const digits = typeof value === 'number' && Number.isFinite(value) ? String(Math.trunc(value)) : String(value ?? '');
  return /^-?\d+$/.test(digits) ? BigInt(digits) : 0n;
}

export function parseMemberHistory(raw: string): MemberHistory {
  const out = new Map<string, readonly MemberEvent[]>();
  const parsed = parseJson(raw.replace(LONG_NUMBER, '$1"$2"'));
  if (!isObject(parsed)) return out;
  for (const [member, events] of Object.entries(parsed)) {
    if (!Array.isArray(events)) continue;
    out.set(member, events.filter(isObject).map((e) => ({ type: Number(whole(e.type)), at: Number(whole(e.createdTime)), message: whole(e.param3) })));
  }
  return out;
}

function readMessage(events: readonly MemberEvent[], id: bigint, ms: number): { at: number } | null {
  let from: MemberEvent = { type: 0, at: 0, message: 0n };
  for (const e of events) {
    if (e.type !== READ) {
      from = e;
      continue;
    }
    if (id < from.message || (from.message === 0n && ms < unixMs(from.at)) || id > e.message) continue;
    return { at: id === e.message ? e.at : 0 };
  }
  return null;
}

export function markReceipts(msg: ParsedMessage, chatId: string, sentMs: number, history: MemberHistory, own: ReadonlySet<string>): void {
  const id = whole(msg.id);
  let count = 0;
  for (const [member, events] of history) {
    if (own.has(member)) continue;
    const read = readMessage(events, id, sentMs);
    if (!read) continue;
    count++;
    const at = chatId.startsWith('u') ? tsToIso(read.at) : '';
    if (at) msg.read_at = at;
  }
  if (count > 0) msg.read_count = count;
}

export function hasReceipts(msg: ParsedMessage, chatId: string): boolean {
  return msg.from_me === true && msg.type !== 'unsent' && msg.type !== 'event' && /^[ucr]/.test(chatId);
}
