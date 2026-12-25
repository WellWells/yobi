import { namesAddress, parseAddressList } from '../../../../shared/mailAddress';
import { splitMailId } from '../../../mail/mailIds';
import { replySubject } from '../../../mail/mailMessage';
import type { PreparedMail } from '../../../mail/mailService';
import { asRecord, parseJsonValue } from '../toolContracts';
import type { Args, Fact, LedgerView } from '../toolContracts';

export const MAIL_MESSAGE = 'mail_message';

let accountAddress: () => string = () => '';
let addressOfAccount: (id: string) => string = () => '';

export function setMailAccountAddress(read: () => string, byId: (id: string) => string = () => ''): void {
  accountAddress = read;
  addressOfAccount = byId;
}

export function defaultAccount(): string {
  return accountAddress();
}

export interface MailSource {
  accounts: () => string[];
  prepare: (args: Args) => Promise<PreparedMail>;
}

let source: MailSource | null = null;

export function setMailSource(live: MailSource | null): void {
  source = live;
}

export function mailSource(): MailSource | null {
  return source;
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).map((v) => v.trim()).filter(Boolean);
  return typeof value === 'string' ? value.split(',').map((v) => v.trim()).filter(Boolean) : [];
}

export function messageLabel(fact: Fact | undefined, id: string): string {
  if (!fact) return id;
  const subject = fact.fields.subject || '';
  return fact.fields.from ? `${subject} — ${fact.fields.from}` : subject || id;
}

export function extractMailFacts(tool: string, text: string): Fact[] {
  const obj = asRecord(parseJsonValue(text));
  if (!obj) return [];
  const rows = tool === 'mail_search' && Array.isArray(obj.messages) ? obj.messages : tool === 'mail_read' ? [obj] : [];
  return rows.map(asRecord).filter((row): row is Record<string, unknown> => Boolean(row && str(row.id)))
    .map((row) => ({
      kind: MAIL_MESSAGE,
      key: str(row.id),
      fields: { subject: str(row.subject), from: str(row.from), replyTo: str(row.reply_to), to: str(row.to), cc: str(row.cc), account: str(row.account) },
      source: 'tool' as const,
    }));
}

export function sendingAccount(args: Args, ledger: LedgerView): string {
  const from = str(args.from).trim();
  if (from) return from;
  const replyId = str(args.reply_to);
  if (!replyId) return '';
  const { accountId } = splitMailId(replyId);
  return (accountId ? addressOfAccount(accountId) : '') || ledger.fact(MAIL_MESSAGE, replyId)?.fields.account || '';
}

export function replyRecipient(fact: Fact | undefined): string {
  return fact ? fact.fields.replyTo || fact.fields.from || '' : '';
}

export function shownSender(args: Args, ledger: LedgerView): string {
  return sendingAccount(args, ledger) || defaultAccount();
}

export function shownRecipients(args: Args, ledger: LedgerView): string {
  const replyId = str(args.reply_to);
  return str(args.to) || (replyId ? replyRecipient(ledger.fact(MAIL_MESSAGE, replyId)) : '');
}

export function expectedSubject(args: Args, ledger: LedgerView): string {
  const given = str(args.subject).trim();
  if (given) return given;
  const original = str(args.reply_to) ? ledger.fact(MAIL_MESSAGE, str(args.reply_to)) : undefined;
  return original ? replySubject(original.fields.subject) : '';
}

export function bareAddresses(text: string): string[] {
  return parseAddressList(text).addresses.map((one) => one.address.toLowerCase());
}

export function peopleKey(text: string): string {
  return [...new Set(bareAddresses(text))].sort().join(',');
}

export function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function headerFields(ledger: LedgerView): string[] {
  return ledger.facts(MAIL_MESSAGE)
    .flatMap((fact) => [fact.fields.replyTo, fact.fields.from, fact.fields.to, fact.fields.cc])
    .filter(Boolean);
}

export function unnamedRecipients(args: Args, ledger: LedgerView): string[] {
  const headers = new Set(headerFields(ledger).flatMap(bareAddresses));
  return [args.to, args.cc, args.bcc].flatMap((field) => bareAddresses(str(field)))
    .filter((address) => !headers.has(address) && !namesAddress(ledger.userWords, address));
}
