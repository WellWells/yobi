import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressObject } from 'mailparser';
import { config } from '../config';
import { recordDownloads, yobiDownloadsDir } from '../downloadsCache';
import { declaredExtension, isRunnableName, looksLikeProgram, PROGRAM_SNIFF_BYTES } from '../executableFiles';
import { markFromInternet } from '../internetMark';
import { sanitizeDownloadName } from '../flow/skills/fileOps';
import { saveIntoFolder } from '../flow/skills/savedDownloads';
import { setMailAccountAddress, setMailSource } from '../flow/agent/connectors/mailContract';
import { prepareAttachmentCall } from '../mcp/agentAttachmentGuard';
import type { McpCallAccess } from '../mcp/mcpTypes';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import type { CallVerdict } from '../thunderbird/attachmentPolicy';
import { defaultMailAccount, usableMailAccounts, type MailAccount, type MailAccountsSource } from './mailAccount';
import { createMailConnector, type MailConnector } from './mailClient';
import { composeRaw } from './mailCompose';
import { deliverMail } from './mailDelivery';
import { microsoftTokens, openMailImap, openMailSmtp } from './mailSignIn';
import { createMailMcpServer, normalizeAttachmentArgs, sendArgs } from './mailMcpServer';
import type { AddressLike } from './mailMessage';
import { createMailService, MailToolError, type MailAccountRef, type MailService, type ParsedMail } from './mailService';

export const ATTACHMENT_SAVE_MAX_BYTES = 50 * 1024 * 1024;

function mailSource(): MailAccountsSource {
  return { mailAccounts: config.mailAccounts, mailDefaultId: config.mailDefaultId };
}

function accountById(id: string): MailAccount | null {
  return usableMailAccounts(mailSource()).find((account) => account.id === id) ?? null;
}

const MICROSOFT_SMTP_HOSTS = /(^|\.)(outlook\.com|office365\.com)$/i;

export function serverFilesSent(account: MailAccount): boolean {
  return account.auth === 'microsoft' || MICROSOFT_SMTP_HOSTS.test(account.smtp.host.trim());
}

export function mailAccountRefs(): MailAccountRef[] {
  const usable = usableMailAccounts(mailSource());
  const first = defaultMailAccount(mailSource());
  const ordered = first ? [first, ...usable.filter((account) => account.id !== first.id)] : usable;
  return ordered.map((account) => ({
    id: account.id, address: account.address, canRead: account.imap !== null, serverFilesSent: serverFilesSent(account),
  }));
}

const connectors = new Map<string, MailConnector>();
let service: MailService | null = null;

setMailAccountAddress(
  () => defaultMailAccount(mailSource())?.address ?? '',
  (id) => accountById(id)?.address ?? '',
);

function connectorFor(accountId: string): MailConnector {
  let connector = connectors.get(accountId);
  if (!connector) {
    connector = createMailConnector({ account: () => accountById(accountId), open: openMailImap });
    connectors.set(accountId, connector);
  }
  return connector;
}

function addresses(value: AddressObject | AddressObject[] | undefined): AddressLike[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.flatMap((entry) => entry.value.flatMap((address) => address.group ?? [address]));
}

export async function parseMail(raw: Buffer): Promise<ParsedMail> {
  const { simpleParser } = await import('mailparser');
  const parsed = await simpleParser(raw, { skipImageLinks: true, skipTextLinks: true });
  return {
    from: addresses(parsed.from),
    to: addresses(parsed.to),
    cc: addresses(parsed.cc),
    replyTo: addresses(parsed.replyTo),
    subject: parsed.subject,
    date: parsed.date,
    text: parsed.text ?? '',
    messageId: parsed.messageId,
    references: parsed.references,
    attachments: parsed.attachments.map((part) => ({
      filename: part.filename, size: part.size, contentType: part.contentType, content: part.content,
    })),
  };
}

const MAIL_BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set([
  'docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppam', 'one', 'onepkg', 'hta', 'wsc', 'sct',
]);

export async function saveMailAttachment(name: string, content: Buffer): Promise<string> {
  const safeName = sanitizeDownloadName(name) || 'attachment';
  if (isRunnableName(safeName) || MAIL_BLOCKED_EXTENSIONS.has(declaredExtension(safeName))
    || looksLikeProgram(content.subarray(0, PROGRAM_SNIFF_BYTES))) {
    throw new MailToolError(`Yobi does not save programs, scripts or archives (${safeName}); the user can open it from their mail app`);
  }
  if (content.length > ATTACHMENT_SAVE_MAX_BYTES) {
    throw new MailToolError(`"${safeName}" is larger than 50 MB; the user can save it from their mail app`);
  }
  const temp = path.join(os.tmpdir(), `yobi-mail-${randomUUID()}`);
  await fs.writeFile(temp, content);
  try {
    const saved = await saveIntoFolder(temp, yobiDownloadsDir(), safeName);
    await markFromInternet(saved);
    await recordDownloads([saved]).catch(() => {});
    return saved;
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}

function mailService(): MailService {
  service ??= createMailService({
    accounts: mailAccountRefs,
    backend: (accountId) => connectorFor(accountId).backend(),
    compose: composeRaw,
    send: async (accountId, mail, signal) => {
      const account = accountById(accountId);
      if (!account || account.address !== mail.from) throw new MailToolError(`${mail.from} is no longer set up, so nothing was sent`);
      const transport = await openMailSmtp(account);
      try {
        await deliverMail(transport, mail, signal);
      } finally {
        transport.close();
      }
    },
    parse: parseMail,
    saveFile: saveMailAttachment,
    now: () => new Date(),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  return service;
}

setMailSource({
  accounts: () => mailAccountRefs().map((account) => account.address),
  prepare: async (args) => {
    const normalized = normalizeAttachmentArgs(args);
    if ('denied' in normalized) throw new MailToolError(normalized.denied);
    return mailService().prepare(sendArgs(normalized.args));
  },
});

export function sharedMailService(): MailService {
  return mailService();
}

export async function connectMailMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createMailMcpServer(mailService()), clientName, clientVersion);
}

export function prepareMailCall(args: Record<string, unknown>, access: McpCallAccess = {}): Promise<CallVerdict> {
  const normalized = normalizeAttachmentArgs(args);
  return 'denied' in normalized ? Promise.resolve(normalized) : prepareAttachmentCall(normalized.args, 'attachments', access);
}

export async function closeMailConnection(accountId?: string): Promise<void> {
  const ids = accountId ? [accountId] : [...connectors.keys()];
  if (accountId) microsoftTokens.forget(accountId);
  for (const id of ids) {
    await connectors.get(id)?.close();
    connectors.delete(id);
  }
}
