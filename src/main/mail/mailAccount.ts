import type { ImapConfig, MailAccountConfig, SmtpConfig } from '../configTypes';
import { resolveImapServer, type MailServer } from '../../shared/mailProviders';
import type { MailAuthKind } from '../../shared/microsoftMail';
import { isSmtpAccountComplete } from '../smtpAccount';

export interface MailAccount {
  id: string;
  address: string;
  auth: MailAuthKind;
  password: string;
  smtp: SmtpConfig;
  imap: MailServer | null;
}

export interface MailAccountsSource {
  mailAccounts: readonly MailAccountConfig[];
  mailDefaultId: string;
}

export function mailAccountOf(entry: MailAccountConfig): MailAccount | null {
  const smtp: SmtpConfig = { host: entry.smtp.host, port: entry.smtp.port, user: entry.address, password: entry.password };
  const complete = entry.auth === 'microsoft'
    ? Boolean(entry.address.trim() && entry.smtp.host.trim())
    : isSmtpAccountComplete(smtp);
  if (!complete) return null;
  return {
    id: entry.id, address: entry.address, auth: entry.auth, password: entry.password, smtp,
    imap: resolveImapServer(entry.address, entry.imap),
  };
}

export function mailAccountFrom(smtp: SmtpConfig, imap: ImapConfig, id = '', auth: MailAuthKind = 'password'): MailAccount | null {
  return mailAccountOf({ id, address: smtp.user, auth, password: smtp.password, smtp: { host: smtp.host, port: smtp.port }, imap });
}

export function usableMailAccounts(source: MailAccountsSource): MailAccount[] {
  return source.mailAccounts.map(mailAccountOf).filter((account): account is MailAccount => account !== null);
}

export function defaultMailAccount(source: MailAccountsSource): MailAccount | null {
  const usable = usableMailAccounts(source);
  return usable.find((account) => account.id === source.mailDefaultId) ?? usable[0] ?? null;
}

export function findMailAccount(source: MailAccountsSource, ref: string | undefined): MailAccount | null {
  const key = (ref ?? '').trim().toLowerCase();
  if (!key) return defaultMailAccount(source);
  return usableMailAccounts(source).find((account) => account.id === key || account.address.toLowerCase() === key) ?? null;
}

export function canReadMail(account: MailAccount | null): account is MailAccount & { imap: MailServer } {
  return account !== null && account.imap !== null;
}

export function readableMailAccounts(source: MailAccountsSource): (MailAccount & { imap: MailServer })[] {
  return usableMailAccounts(source).filter(canReadMail);
}

export function mailAccountKey(account: MailAccount & { imap: MailServer }): string {
  return JSON.stringify([account.imap.host, account.imap.port, account.address, account.auth === 'microsoft' ? 'microsoft' : account.password]);
}
