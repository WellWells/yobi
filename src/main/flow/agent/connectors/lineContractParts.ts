import { createHash } from 'node:crypto';
import { clipLine } from '../../../../shared/textBudget';
import { taggedIds } from '../../../line/lineMention';
import { asRecord, embeddedError, failedResult, failureWords, parseJsonValue, uncertainResult } from '../toolContracts';
import type { Args, DescribedRow, Fact, InterpretedResult, LedgerView } from '../toolContracts';

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

const BIDI_CONTROLS: ReadonlySet<number> = new Set([
  0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069,
]);
const NAMED_ESCAPES: Readonly<Record<number, string>> = { 0x09: 't', 0x0a: 'n', 0x0d: 'r' };

function unshown(code: number): boolean {
  return code < 0x20 || code === 0x7f || code === 0x85 || code === 0x2028 || code === 0x2029 || BIDI_CONTROLS.has(code);
}

export function escapeText(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (!unshown(code)) {
      out += ch;
      continue;
    }
    const named = NAMED_ESCAPES[code];
    if (named) out += `\\${named}`;
    else if (code < 0x20 || code === 0x7f) out += `\\x${code.toString(16).padStart(2, '0')}`;
    else out += `\\u${code.toString(16).padStart(4, '0')}`;
  }
  return out;
}

export function shownLine(text: string, limit = 200): string {
  return escapeText(clipLine(text, limit));
}

export function textRow(key: 'content' | 'previous', text: string): DescribedRow {
  return { key, value: escapeText(text.replace(/\s+/g, ' ').trim()) };
}

export function shownList(list: readonly string[]): string {
  return list.map(escapeText).join('\n');
}

export function isDryRun(args: Args): boolean {
  return args.dry_run === true;
}

export function fileList(args: Args): string[] {
  const raw = args.file;
  const list = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw];
  return list.filter((entry): entry is string => typeof entry === 'string' && entry !== '');
}

export function digest16(text: string): string {
  return createHash('sha256').update(text, 'utf-8').digest('hex').slice(0, 16);
}

export function writeError(text: string, tool: string): InterpretedResult {
  const unclear = asRecord(parseJsonValue(text))?.error === 'SEND_UNCERTAIN';
  return unclear ? uncertainResult(text, tool) : failedResult(failureWords(text), tool);
}

export function interpretChange(tool: string, text: string, isError: boolean): InterpretedResult {
  if (isError) return writeError(text, tool);
  const plan = asRecord(parseJsonValue(text));
  if (plan?.dry_run === true) return { outcome: 'succeeded', summary: 'previewed; nothing was changed' };
  if (embeddedError(text)) return writeError(text, tool);
  if (plan?.sent === true) return { outcome: 'succeeded', summary: 'LINE did it; do not repeat it' };
  return { outcome: 'succeeded', summary: '' };
}

export const RECIPIENT_FACT = 'line_recipient';
export const ENCRYPTION_FACT = 'line_encryption';
export const QUOTED_FACT = 'line_quoted_message';
export const MENTION_FACT = 'line_mentions';

export function mentionList(args: Args): string[] {
  return Array.isArray(args.mention) ? args.mention.map(String) : str(args.mention) ? [str(args.mention)] : [];
}

export function mentionKey(args: Args): string {
  return digest16(`${str(args.message)}\n${mentionList(args).join('\n')}${args.mention_all === true ? '\n@All' : ''}`);
}

function mentionsOf(plan: Record<string, unknown>): Record<string, unknown>[] {
  return (Array.isArray(plan.mentions) ? plan.mentions : []).map((one) => asRecord(one) ?? {});
}

export function taggedIn(plan: Record<string, unknown>): string[] {
  return taggedIds(mentionsOf(plan).map(({ id }) => ({ id: str(id) })));
}

export function notesBefore(text: string): string[] {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.startsWith('{') || line.startsWith('['));
  return at < 0 ? lines : lines.slice(0, at);
}

export function resolvedAccount(text: string): string {
  for (const line of notesBefore(text)) {
    const said = /^note: account: (.+?)(?: \(the same LINE user as .*)?$/.exec(line.trim());
    if (said) return said[1].trim();
  }
  return '';
}

export function extractSendFacts(args: Args, text: string): Fact[] {
  const plan = asRecord(parseJsonValue(text));
  const to = str(plan?.to) || str(plan?.chat_id);
  if (!plan || !to) return [];
  const chatType = str(plan.chat_type) || (str(plan.chat_id) ? 'group' : '');
  const account = resolvedAccount(text) || str(args.account);
  const facts: Fact[] = [{
    kind: RECIPIENT_FACT,
    key: str(args.to),
    fields: { chat_id: to, name: str(plan.to_name), chat_type: chatType, ...(account ? { account } : {}) },
    source: 'tool',
  }];
  const version = asRecord(plan.text_message)?.e2ee_version ?? plan.e2ee_version;
  if (typeof version === 'number') {
    facts.push({ kind: ENCRYPTION_FACT, key: accountKey({ account }, str(args.to)), fields: { e2ee_version: String(version), chat_type: str(plan.chat_type) }, source: 'tool' });
  }
  const quoted = asRecord(plan.reply_to) ?? asRecord(asRecord(plan.text_message)?.reply_to);
  if (quoted && typeof quoted.id === 'string') {
    facts.push({
      kind: QUOTED_FACT,
      key: quoted.id,
      fields: { sender: str(quoted.sender), sent_at: str(quoted.sent_at), type: str(quoted.type), content: str(quoted.content) },
      source: 'tool',
    });
  }
  const tagged = mentionsOf(plan).map((one) => str(one.name) || str(one.text)).filter(Boolean);
  if (tagged.length > 0) {
    facts.push({ kind: MENTION_FACT, key: mentionKey(args), fields: { names: [...new Set(tagged)].join(', '), chat_id: to, ids: taggedIn(plan).join(' ') }, source: 'tool' });
  }
  return facts;
}

export function interpretRows(tool: string, done: string, text: string, isError: boolean): InterpretedResult {
  if (isError) return failedResult(failureWords(text), tool);
  const embedded = embeddedError(text);
  if (embedded) return failedResult(embedded, tool);
  const rows = parseJsonValue(text);
  if (!Array.isArray(rows)) return { outcome: 'succeeded', summary: '' };
  const counts = new Map<string, number>();
  for (const row of rows) {
    const status = str(asRecord(row)?.status);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  const others = [...counts].filter(([status]) => status !== done).map(([status, n]) => `${status || 'unknown'} ${n}`);
  const summary = `${done} ${counts.get(done) ?? 0} of ${rows.length}${others.length > 0 ? ` (${others.join(', ')})` : ''}`;
  return { outcome: 'succeeded', summary };
}

export function accountRows(args: Args): DescribedRow[] {
  const account = str(args.account).trim();
  return account ? [{ key: 'account', value: escapeText(account) }] : [];
}

export function accountKey(args: Args, key: string): string {
  const account = str(args.account).trim();
  return account ? `${account}|${key}` : key;
}

export function recipientRow(args: Args, ledger: LedgerView): DescribedRow {
  const to = str(args.to);
  const known = ledger.fact(RECIPIENT_FACT, to)?.fields;
  if (!known) return { key: 'recipients', value: escapeText(to) };
  return { key: 'recipients', value: `${escapeText(known.name || known.chat_id || to)} (${escapeText(known.chat_type || known.chat_id)})` };
}

export function encryptionRows(args: Args, ledger: LedgerView): DescribedRow[] {
  const to = str(args.to);
  const known = (ledger.fact(ENCRYPTION_FACT, accountKey(args, to)) ?? ledger.fact(ENCRYPTION_FACT, to))?.fields;
  const chat = ledger.fact(RECIPIENT_FACT, to)?.fields;
  return unencryptedRows(known?.chat_type || (chat?.chat_type ?? ''), chat?.chat_id ?? to, known?.e2ee_version === '0');
}

export function unencryptedRows(chatType: string, chatId: string, plain: boolean): DescribedRow[] {
  if (chatType === 'open' || chatType === 'thread' || OPEN_CHAT_ID.test(chatId)) {
    return [{ key: 'encryption', value: 'not end-to-end encrypted; everyone in the community sees it', valueKey: 'agent.mcp.confirm.lineOpenChatUnencrypted' }];
  }
  return plain ? [{ key: 'encryption', value: 'not end-to-end encrypted', valueKey: 'agent.mcp.confirm.lineUnencrypted' }] : [];
}

export function mentionRows(args: Args, ledger: LedgerView): DescribedRow[] {
  if (args.mention_all === true) return [{ key: 'mentions', value: 'everyone in the group', valueKey: 'agent.mcp.confirm.mentionAll' }];
  const people = mentionList(args);
  if (people.length === 0) return [];
  return [{ key: 'mentions', value: escapeText(ledger.fact(MENTION_FACT, mentionKey(args))?.fields.names || people.join(', ')) }];
}

export function replyRow(replyTo: string, ledger: LedgerView): DescribedRow {
  const quoted = ledger.fact(QUOTED_FACT, replyTo)?.fields;
  if (!quoted) return { key: 'replyTo', value: escapeText(replyTo) };
  return { key: 'replyTo', value: shownLine(`${quoted.sender}: ${quoted.content || quoted.type}`) };
}

const OPEN_CHAT_ID = /^[mt][0-9a-f]{32}$/;
