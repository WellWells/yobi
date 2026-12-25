import { localIsoString } from '../../shared/localTime';
import { formatAddress as formatMailAddress, isMailAddress, quoteName } from '../../shared/mailAddress';

export const BODY_MAX_CHARS = 8_000;

export interface AddressLike {
  name?: string;
  address?: string;
}

export interface MailSummaryInput {
  id: string;
  from?: readonly AddressLike[];
  replyTo?: readonly AddressLike[];
  to?: readonly AddressLike[];
  subject?: string;
  date?: Date;
  unread: boolean;
  starred: boolean;
  attachments: number;
  labels?: readonly string[];
}

export interface MailSummary {
  id: string;
  account?: string;
  from: string;
  reply_to?: string;
  to?: string;
  subject: string;
  date: string;
  unread?: true;
  starred?: true;
  attachments?: number;
  labels?: string[];
}

export interface ParsedAttachmentLike {
  filename?: string;
  size?: number;
  contentType?: string;
}

export interface ParsedMailLike {
  from?: readonly AddressLike[];
  replyTo?: readonly AddressLike[];
  to?: readonly AddressLike[];
  cc?: readonly AddressLike[];
  subject?: string;
  date?: Date;
  text?: string;
  attachments?: readonly ParsedAttachmentLike[];
}

export interface MailAttachmentInfo {
  index: number;
  name: string;
  size: number;
  type: string;
}

export interface MailDetail {
  id: string;
  from: string;
  reply_to?: string;
  to: string;
  cc?: string;
  subject: string;
  date: string;
  body: string;
  truncated?: { shown_chars: number; total_chars: number };
  attachments?: MailAttachmentInfo[];
}

export function replySubject(subject: string | undefined): string {
  const bare = (subject ?? '').trim();
  return /^(re|回覆|回复)\s*[:：]/i.test(bare) ? bare : `Re: ${bare}`.trim();
}

export function formatAddress(entry: AddressLike): string {
  const address = (entry.address ?? '').trim();
  if (isMailAddress(address)) return formatMailAddress({ name: entry.name, address });
  return quoteName([entry.name?.trim(), address].filter(Boolean).join(' '));
}

export function formatAddresses(list: readonly AddressLike[] | undefined): string {
  return (list ?? []).map(formatAddress).filter(Boolean).join(', ');
}

export function divergentReplyTo(from: readonly AddressLike[] | undefined, replyTo: readonly AddressLike[] | undefined): string {
  const addresses = (list: readonly AddressLike[] | undefined) => new Set((list ?? []).map((a) => (a.address ?? '').trim().toLowerCase()).filter(Boolean));
  const target = addresses(replyTo);
  if (target.size === 0) return '';
  const sender = addresses(from);
  const same = target.size === sender.size && [...target].every((address) => sender.has(address));
  return same ? '' : formatAddresses(replyTo);
}

function dateText(date: Date | undefined): string {
  return date && !Number.isNaN(date.getTime()) ? localIsoString(date) : '';
}

export function toMailSummary(input: MailSummaryInput): MailSummary {
  const summary: MailSummary = {
    id: input.id,
    from: formatAddresses(input.from),
    subject: (input.subject ?? '').trim(),
    date: dateText(input.date),
  };
  const replyTo = divergentReplyTo(input.from, input.replyTo);
  if (replyTo) summary.reply_to = replyTo;
  const to = formatAddresses(input.to);
  if (to) summary.to = to;
  if (input.unread) summary.unread = true;
  if (input.starred) summary.starred = true;
  if (input.attachments > 0) summary.attachments = input.attachments;
  if (input.labels && input.labels.length > 0) summary.labels = [...input.labels];
  return summary;
}

export function cleanBody(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function clipBody(text: string, max: number): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  return { text: text.slice(0, max), truncated: true };
}

export function listAttachments(parsed: ParsedMailLike): MailAttachmentInfo[] {
  return (parsed.attachments ?? [])
    .map((part, index) => ({ part, index }))
    .filter(({ part }) => Boolean(part.filename?.trim()))
    .map(({ part, index }) => ({
      index,
      name: part.filename!.trim(),
      size: part.size ?? 0,
      type: part.contentType ?? 'application/octet-stream',
    }));
}

export function toMailDetail(id: string, parsed: ParsedMailLike, maxChars: number = BODY_MAX_CHARS): MailDetail {
  const full = cleanBody(parsed.text ?? '');
  const clipped = clipBody(full, maxChars);
  const detail: MailDetail = {
    id,
    from: formatAddresses(parsed.from),
    to: formatAddresses(parsed.to),
    subject: (parsed.subject ?? '').trim(),
    date: dateText(parsed.date),
    body: clipped.text,
  };
  const replyTo = divergentReplyTo(parsed.from, parsed.replyTo);
  if (replyTo) detail.reply_to = replyTo;
  const cc = formatAddresses(parsed.cc);
  if (cc) detail.cc = cc;
  if (clipped.truncated) detail.truncated = { shown_chars: clipped.text.length, total_chars: full.length };
  const attachments = listAttachments(parsed);
  if (attachments.length > 0) detail.attachments = attachments;
  return detail;
}

export interface BodyStructureLike {
  type?: string;
  disposition?: string;
  dispositionParameters?: Record<string, string>;
  parameters?: Record<string, string>;
  childNodes?: readonly BodyStructureLike[];
}

export function countAttachments(node: BodyStructureLike | undefined): number {
  if (!node) return 0;
  if (node.childNodes && node.childNodes.length > 0) {
    return node.childNodes.reduce((sum, child) => sum + countAttachments(child), 0);
  }
  const named = Boolean(node.dispositionParameters?.filename || node.parameters?.name);
  return node.disposition?.toLowerCase() === 'attachment' || (named && node.disposition?.toLowerCase() !== 'inline') ? 1 : 0;
}
