import { invalid } from './lineArgs';
import { goQuote } from './lineGoText';
import { goTrimSpace } from './lineMessageParts';
import { keepRowMs, MESSAGE_KEY_ORDER } from './schema';

const CHAT_FIELDS = ['account', 'chat_id', 'name', 'type', 'last_message_at', 'parent_chat_id', 'member_count', 'hidden', 'muted', 'pinned', 'folder'];
const CONTACT_FIELDS = ['account', 'contact_id', 'display_name', 'is_me', 'profile_name', 'nickname', 'chat_id', 'type', 'source', 'community'];
const MEMBER_FIELDS = ['id', 'name', 'is_me', 'role', 'state', 'invited', 'joined_at', 'chat_id', 'message_count', 'last_sent_at'];
const SEARCH_FIELDS = ['account', 'chat_id', 'chat_name', 'chat_type', ...MESSAGE_KEY_ORDER];

export const FIELDS_OF: Readonly<Record<string, readonly string[]>> = {
  line_get_history: MESSAGE_KEY_ORDER,
  line_read_around: MESSAGE_KEY_ORDER,
  line_search_messages: SEARCH_FIELDS,
  line_list_chats: CHAT_FIELDS,
  line_get_contacts: CONTACT_FIELDS,
  line_get_members: MEMBER_FIELDS,
};

const EXAMPLE = ['chat_name', 'id', 'sent_at', 'sender', 'content'];

export function fieldsExample(names: readonly string[]): string {
  const picked = EXAMPLE.filter((name) => names.includes(name));
  return (picked.length < 2 ? names.slice(0, 2) : picked).join(',');
}

function editDistance(a: string, b: string): number {
  const s = [...a];
  const t = [...b];
  const d = Array.from({ length: s.length + 1 }, (_, i) => Array.from({ length: t.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= s.length; i++) {
    for (let j = 1; j <= t.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && s[i - 1] === t[j - 2] && s[i - 2] === t[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[s.length][t.length];
}

function suggest(typed: string, names: readonly string[]): string[] {
  const t = typed.toLowerCase();
  const n = [...t].length;
  if (n === 0) return [];
  let best = n <= 2 ? 0 : n <= 4 ? 1 : 2;
  let out: string[] | null = null;
  for (const name of names) {
    const d = editDistance(t, name.toLowerCase());
    if (d > best) continue;
    if (d < best || out === null) {
      best = d;
      out = [name];
    } else if (!out.includes(name)) out.push(name);
  }
  if (out === null && n >= 3) out = names.filter((name, i) => name.toLowerCase().startsWith(t) && names.indexOf(name) === i);
  return (out ?? []).slice(0, 3);
}

function didYouMean(typed: string, names: readonly string[]): string {
  const s = suggest(typed, names);
  if (s.length === 0) return '';
  const list = s.length < 2 ? s.join('') : `${s.slice(0, -1).join(', ')} or ${s[s.length - 1]}`;
  return `; did you mean ${list}?`;
}

export function fieldsArg(tool: string, value: unknown): string[] | null {
  const names = FIELDS_OF[tool];
  if (!names || value === undefined || value === null || value === '') return null;
  const raw = Array.isArray(value) ? value.map(String).join(',') : String(value);
  const all = `(fields of ${tool}: ${names.join(', ')})`;
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const field = goTrimSpace(part);
    if (field === '') throw invalid(`fields needs comma-separated field names, e.g. fields ${fieldsExample(names)} ${all}`);
    if (!names.includes(field)) throw invalid(`fields: ${tool} has no field ${goQuote(field)}${didYouMean(field, names)} ${all}`);
    if (out.includes(field)) throw invalid(`fields names ${field} more than once`);
    out.push(field);
  }
  return out;
}

export function fieldsParam(tool: string): { type: 'string'; description: string } {
  const example = fieldsExample(FIELDS_OF[tool] ?? []);
  return {
    type: 'string',
    description: `Optional: comma-separated top-level JSON fields to keep, in that order (such as ${example}); a named id or sender_id is kept on every row`,
  };
}

export function selects(fields: readonly string[] | null, field: string): boolean {
  return fields?.includes(field) === true;
}

export function selectFields<T extends object>(rows: readonly T[], fields: readonly string[] | null): T[] {
  if (!fields) return [...rows];
  return rows.map((row) => {
    const source = row as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const field of fields) {
      if (source[field] !== undefined) out[field] = source[field];
    }
    return keepRowMs(out as T, row);
  });
}
