export class MailIdError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailIdError';
  }
}

export type MailRef =
  | { kind: 'gmail'; emailId: string }
  | { kind: 'imap'; folder: string; uidValidity: string; uid: number };

export function encodeMailId(ref: MailRef): string {
  if (ref.kind === 'gmail') return `g${ref.emailId}`;
  return `m${ref.uid}.${ref.uidValidity}.${Buffer.from(ref.folder, 'utf8').toString('base64url')}`;
}

export const LEGACY_MAIL_ACCOUNT_ID = 'main';

export function qualifyMailId(accountId: string, messageId: string): string {
  return `${accountId}~${messageId}`;
}

export function splitMailId(id: string): { accountId: string | null; messageId: string } {
  const raw = id.trim();
  const tilde = raw.indexOf('~');
  return tilde > 0 ? { accountId: raw.slice(0, tilde), messageId: raw.slice(tilde + 1) } : { accountId: null, messageId: raw };
}

export function lostAnswerText(messageId: string | undefined, reason: string): string {
  return `The mail was handed to the mail server and the connection was lost before it answered, so it may have been sent.${messageId ? ` Message-ID: ${messageId}` : ''} (${reason})`;
}

export function lostMessageId(text: string): string {
  return /may have been sent\. Message-ID: (<[^<>\s]+>)/.exec(text)?.[1] ?? '';
}

export function decodeMailId(id: string): MailRef {
  const raw = splitMailId(id).messageId;
  const gmail = /^g(\d+)$/.exec(raw);
  if (gmail) return { kind: 'gmail', emailId: gmail[1] };
  const imap = /^m(\d+)\.(\d+)\.([A-Za-z0-9_-]+)$/.exec(raw);
  if (imap) {
    const folder = Buffer.from(imap[3], 'base64url').toString('utf8');
    if (folder) return { kind: 'imap', folder, uidValidity: imap[2], uid: Number(imap[1]) };
  }
  throw new MailIdError(`"${id}" is not a message id from mail_search; search again and use an id from its results`);
}
