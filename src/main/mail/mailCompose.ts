import { createTransport, type Transporter } from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import type { MailComposerOptions } from 'nodemailer/lib/mail-composer';
import type { SmtpConfig } from '../configTypes';
import { renderEmailHtml } from '../flow/skills/emailHtml';

export interface ReplyContext {
  messageId?: string;
  references?: string | readonly string[];
  subject?: string;
}

export interface OutgoingMail {
  from: string;
  fromName?: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  body: string;
  attachments?: readonly ({ path: string } | { filename: string; content: Buffer })[];
  replyTo?: ReplyContext;
  messageId?: string;
}

export function createSmtpTransport(smtp: SmtpConfig, accessToken?: string): Transporter {
  return createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    requireTLS: smtp.port !== 465,
    auth: accessToken ? { type: 'OAuth2', user: smtp.user, accessToken } : { user: smtp.user, pass: smtp.password },
    disableUrlAccess: true,
  });
}

export { replySubject } from './mailMessage';

function referenceList(value: string | readonly string[] | undefined): string[] {
  if (!value) return [];
  const list = typeof value === 'string' ? value.split(/\s+/) : [...value];
  return list.map((id) => id.trim()).filter(Boolean);
}

export function replyReferences(original: ReplyContext): string[] {
  const ids = [...referenceList(original.references), ...referenceList(original.messageId)];
  return [...new Set(ids)];
}

export function mailOptions(mail: OutgoingMail): MailComposerOptions {
  const html = mail.body.trim() ? renderEmailHtml(mail.body) : '';
  const options: MailComposerOptions = {
    from: mail.fromName ? { name: mail.fromName, address: mail.from } : mail.from,
    to: mail.to,
    subject: mail.subject,
    text: mail.body,
    disableUrlAccess: true,
    ...(html ? { html } : {}),
    ...(mail.messageId ? { messageId: mail.messageId } : {}),
    ...(mail.cc ? { cc: mail.cc } : {}),
    ...(mail.bcc ? { bcc: mail.bcc } : {}),
    ...(mail.attachments && mail.attachments.length > 0 ? { attachments: mail.attachments.map((file) => ({ ...file })) } : {}),
  };
  if (mail.replyTo?.messageId) {
    options.inReplyTo = mail.replyTo.messageId;
    options.references = replyReferences(mail.replyTo);
  }
  return options;
}

export interface ComposedMail {
  raw: Buffer;
  messageId: string;
}

export async function composeRaw(mail: OutgoingMail): Promise<ComposedMail> {
  const node = new MailComposer(mailOptions(mail)).compile();
  node.keepBcc = true;
  const raw = await node.build();
  return { raw, messageId: node.messageId() };
}
