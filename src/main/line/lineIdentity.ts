import { LineError } from './errors';
import { isLineMid, tsToIso } from './schema';

export const MAX_CANDIDATES = 20;

const CHAT_ID_PREFIX = /^[ucmtr][0-9a-f]{3,31}$/;

export function isChatIdPrefix(lowered: string): boolean {
  return CHAT_ID_PREFIX.test(lowered);
}

export interface ChatPickRow {
  summary: { chat_id: string; name: string; type: string; last_message_at?: string };
  alt: string;
}

export interface ChatCandidate {
  chat_id: string;
  name: string;
  type: string;
  last_message_at?: string;
}

const PERSON_HINT = 'a contact or open-chat member without a 1:1 chat; use line_search_messages with from to find their messages';

function ambiguous(message: string, hits: readonly ChatPickRow[]): LineError {
  let text = message;
  let shown = hits;
  if (hits.length > MAX_CANDIDATES) {
    text += ` (candidates: the ${MAX_CANDIDATES} most recently active)`;
    shown = hits.slice(0, MAX_CANDIDATES);
  }
  const candidates: ChatCandidate[] = shown.map(({ summary }) => ({
    chat_id: summary.chat_id,
    name: summary.name,
    type: summary.type,
    ...(summary.last_message_at ? { last_message_at: summary.last_message_at } : {}),
  }));
  return new LineError('CHAT_AMBIGUOUS', text, candidates);
}

function chatAmbiguous(arg: string, hits: readonly ChatPickRow[]): LineError {
  return ambiguous(`${hits.length} chats match: ${arg}; use chat_id`, hits);
}

function prefixAmbiguous(arg: string, hits: readonly ChatPickRow[]): LineError {
  return ambiguous(
    `${hits.length} chats match ${arg} (the start of a chat_id or part of a name); add characters of the chat_id or pick from candidates`,
    hits,
  );
}

function personAmbiguous(arg: string, hits: readonly ChatPickRow[]): LineError {
  return ambiguous(`${arg} is ${PERSON_HINT}; ${hits.length} chats contain it in their name, use chat_id`, hits);
}

function chatNotFound(arg: string, person: boolean): LineError {
  return new LineError('CHAT_NOT_FOUND', `no chat matches: ${arg}${person ? ` (${PERSON_HINT})` : ''}`);
}

export function pickChat<R extends ChatPickRow>(
  arg: string,
  rows: readonly R[],
  exactOnly: boolean,
  isPerson: (arg: string) => boolean,
): R {
  const needle = arg.trim();
  if (!needle) throw new LineError('INVALID_ARGUMENT', 'chat is empty');
  for (const row of rows) {
    if (row.summary.chat_id === needle) return row;
  }
  if (exactOnly && isLineMid(needle)) throw chatNotFound(needle, isPerson(needle));
  const low = needle.toLowerCase();
  const tiers: ((name: string) => boolean)[] = [
    (name) => name === needle,
    (name) => name.toLowerCase() === low,
    (name) => name.toLowerCase().includes(low),
  ];
  const used = exactOnly ? tiers.slice(0, 1) : tiers;
  const nameMatches = (row: R, match: (name: string) => boolean): boolean =>
    (row.summary.name !== row.summary.chat_id && match(row.summary.name)) || (row.alt !== '' && match(row.alt));

  for (let tier = 0; tier < used.length; tier++) {
    const match = used[tier];
    if (tier === 2 && isChatIdPrefix(low)) {
      const hits: R[] = [];
      let prefixed = false;
      for (const row of rows) {
        const p = row.summary.chat_id.startsWith(low);
        if (p || nameMatches(row, match)) hits.push(row);
        prefixed ||= p;
      }
      if (prefixed) {
        if (hits.length === 1) return hits[0];
        throw prefixAmbiguous(needle, hits);
      }
    }
    const hits: R[] = [];
    const fallback: R[] = [];
    for (const row of rows) {
      if (!nameMatches(row, match)) continue;
      if (!exactOnly && (row.summary.type === 'thread' || row.summary.type === 'self')) fallback.push(row);
      else hits.push(row);
    }
    const use = hits.length > 0 ? hits : fallback;
    if (tier === 2 && use.length > 0 && isPerson(needle)) throw personAmbiguous(needle, use);
    if (use.length === 1) return use[0];
    if (use.length > 1) throw chatAmbiguous(needle, use);
  }
  throw chatNotFound(needle, isPerson(needle));
}

export interface Person {
  id: string;
  name: string;
  source: 'me' | 'contact' | 'open_chat_member';
  community?: string;
}

export function isPersonIn(people: readonly Person[], arg: string): boolean {
  const low = arg.toLowerCase();
  return people.some((p) => p.id === arg || (p.name !== '' && p.name.toLowerCase() === low));
}

export interface SenderLookup {
  own: ReadonlySet<string>;
  people(): Person[];
  hasSent(id: string): boolean;
  activity(ids: readonly string[]): Map<string, { ms: number; chat: string }>;
  withChat(ids: readonly string[]): Set<string>;
}

export interface SenderCandidate {
  id: string;
  name: string;
  source: string;
  community?: string;
  chat_id?: string;
  last_chat_id?: string;
  last_sent_at?: string;
}

const SOURCE_RANK: Record<string, number> = { me: 0, contact: 1, open_chat_member: 2 };

function sortedOwn(own: ReadonlySet<string>): string[] {
  return [...own].sort();
}

function knownIds(needle: string, people: readonly Person[], lookup: SenderLookup): string[] | null {
  const known = new Set(people.map((p) => p.id));
  const parts = needle.split(',');
  const ids: string[] = [];
  for (const part of parts) {
    const id = part.trim();
    if (!known.has(id) && !lookup.own.has(id)) {
      if (!isLineMid(id)) return null;
      if (!lookup.hasSent(id)) {
        if (parts.length === 1) return null;
        throw new LineError('SENDER_NOT_FOUND', `unknown sender id: ${id}`);
      }
    }
    ids.push(id);
  }
  return ids;
}

function senderAmbiguous(needle: string, hits: Person[], lookup: SenderLookup): LineError {
  const ids = hits.map((h) => h.id);
  const act = lookup.activity(ids);
  const ownChat = lookup.withChat(ids);
  const sorted = [...hits].sort((a, b) => {
    const am = act.get(a.id)?.ms ?? 0;
    const bm = act.get(b.id)?.ms ?? 0;
    if (am !== bm) return bm - am;
    const ar = SOURCE_RANK[a.source] ?? 0;
    const br = SOURCE_RANK[b.source] ?? 0;
    if (ar !== br) return ar - br;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  let message = `${hits.length} people match from ${needle}; pass one id from candidates, or several ids comma-separated`;
  let shown = sorted;
  if (sorted.length > MAX_CANDIDATES) {
    message += ` (candidates: the ${MAX_CANDIDATES} most recently active)`;
    shown = sorted.slice(0, MAX_CANDIDATES);
  }
  const candidates: SenderCandidate[] = shown.map((h) => {
    const a = act.get(h.id);
    const lastSentAt = tsToIso(a?.ms ?? 0);
    return {
      id: h.id,
      name: h.name,
      source: h.source,
      ...(h.community ? { community: h.community } : {}),
      ...(ownChat.has(h.id) ? { chat_id: h.id } : {}),
      ...(a?.chat ? { last_chat_id: a.chat } : {}),
      ...(lastSentAt ? { last_sent_at: lastSentAt } : {}),
    };
  });
  return new LineError('SENDER_AMBIGUOUS', message, candidates);
}

export function senderMids(nameOrMid: string, lookup: SenderLookup): string[] {
  const needle = nameOrMid.trim();
  if (!needle) throw new LineError('INVALID_ARGUMENT', 'from is empty');
  if (needle === 'me') return sortedOwn(lookup.own);
  const people = lookup.people();
  const ids = knownIds(needle, people, lookup);
  if (ids) return ids;
  const low = needle.toLowerCase();
  const tiers: ((name: string) => boolean)[] = [
    (name) => name === needle,
    (name) => name.toLowerCase() === low,
    (name) => name.toLowerCase().includes(low),
  ];
  for (const match of tiers) {
    const hits: Person[] = [];
    const seen = new Set<string>();
    let allMe = true;
    for (const p of people) {
      if (p.name !== '' && match(p.name) && !seen.has(p.id)) {
        seen.add(p.id);
        hits.push(p);
        allMe &&= lookup.own.has(p.id);
      }
    }
    if (hits.length === 0) continue;
    if (allMe) return sortedOwn(lookup.own);
    if (hits.length === 1) return [hits[0].id];
    throw senderAmbiguous(needle, hits, lookup);
  }
  throw new LineError('SENDER_NOT_FOUND', `no contact, open-chat member or sender id matches: ${needle}`);
}
