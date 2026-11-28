/**
 * What the LINE contracts share: reading the arguments, the facts a dry run leaves (who `to` is, the
 * message a reply quotes, whom a tag notifies) and the recipient row of the confirmation.
 */
import { createHash } from 'node:crypto';
import { asRecord, embeddedError, failedResult, parseJsonValue } from '../toolContracts';
import type { Args, DescribedRow, Fact, InterpretedResult, LedgerView } from '../toolContracts';

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function isDryRun(args: Args): boolean {
  return args.dry_run === true;
}

export function digest16(text: string): string {
  return createHash('sha256').update(text, 'utf-8').digest('hex').slice(0, 16);
}

/** A connector's error body says why in `message`; anything else is shown as it came. */
export function errorMessage(text: string): string {
  return str(asRecord(parseJsonValue(text))?.message) || text;
}

export const RECIPIENT_FACT = 'line_recipient';
export const QUOTED_FACT = 'line_quoted_message';
export const MENTION_FACT = 'line_mentions';

export function mentionList(args: Args): string[] {
  return Array.isArray(args.mention) ? args.mention.map(String) : str(args.mention) ? [str(args.mention)] : [];
}

// The names a preview resolved hold only for that text with those tags.
export function mentionKey(args: Args): string {
  return digest16(`${str(args.message)}\n${mentionList(args).join('\n')}`);
}

// What a preview resolved — who `to` is and which message `reply_to` quotes — so the confirmation of
// the real send shows the names the user approved, not bare ids.
export function extractSendFacts(args: Args, text: string): Fact[] {
  const plan = asRecord(parseJsonValue(text));
  if (!plan || typeof plan.to !== 'string') return [];
  const facts: Fact[] = [{
    kind: RECIPIENT_FACT,
    key: str(args.to),
    fields: { chat_id: plan.to, name: str(plan.to_name), chat_type: str(plan.chat_type) },
    source: 'tool',
  }];
  // With files and text, the text carries the reply.
  const quoted = asRecord(plan.reply_to) ?? asRecord(asRecord(plan.text_message)?.reply_to);
  if (quoted && typeof quoted.id === 'string') {
    facts.push({
      kind: QUOTED_FACT,
      key: quoted.id,
      fields: { sender: str(quoted.sender), sent_at: str(quoted.sent_at), type: str(quoted.type), content: str(quoted.content) },
      source: 'tool',
    });
  }
  const tagged = (Array.isArray(plan.mentions) ? plan.mentions : []).map(asRecord).map((m) => str(m?.name) || str(m?.text)).filter(Boolean);
  if (tagged.length > 0) {
    facts.push({ kind: MENTION_FACT, key: mentionKey(args), fields: { names: [...new Set(tagged)].join(', ') }, source: 'tool' });
  }
  return facts;
}

/** Saved rows with their statuses counted ("downloaded 3 of 5 (expired 2)"), so a later turn knows what landed. */
export function interpretRows(tool: string, done: string, text: string, isError: boolean): InterpretedResult {
  if (isError) return failedResult(errorMessage(text), tool);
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

export function recipientRow(args: Args, ledger: LedgerView): DescribedRow {
  const to = str(args.to);
  const known = ledger.fact(RECIPIENT_FACT, to)?.fields;
  if (!known) return { key: 'recipients', value: to };
  return { key: 'recipients', value: `${known.name || known.chat_id || to} (${known.chat_type || known.chat_id})` };
}
