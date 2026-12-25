import { LEGACY_MAIL_ACCOUNT_ID } from './mail/mailIds';
import type { ImapConfig, MailAccountConfig, SmtpConfig, StoredConfig, StoredMailAccount } from './configTypes';

export function normalizeSmtp(raw: unknown): SmtpConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<SmtpConfig>) : {};
  const port = Number(obj.port);
  return {
    host: typeof obj.host === 'string' ? obj.host.trim() : '',
    port: Number.isFinite(port) && port > 0 && port <= 65_535 ? Math.floor(port) : 587,
    user: typeof obj.user === 'string' ? obj.user.trim() : '',
    password: typeof obj.password === 'string' ? obj.password : '',
  };
}

const MAIL_ACCOUNT_ID = /^[a-z0-9]{1,16}$/;

export function migrateLegacyMailAccount(stored: StoredConfig): StoredConfig | null {
  if (stored.smtp === undefined && stored.imap === undefined) return null;
  const { smtp: legacy, imap: legacyImap, ...rest } = stored;
  const address = typeof legacy?.user === 'string' ? legacy.user.trim() : '';
  if (!address || (stored.mailAccounts ?? []).length > 0) return { ...rest, mailAccounts: stored.mailAccounts ?? [] };
  const account: StoredMailAccount = {
    id: LEGACY_MAIL_ACCOUNT_ID,
    address,
    auth: 'password',
    smtp: { host: typeof legacy?.host === 'string' ? legacy.host.trim() : '', port: normalizePort(legacy?.port, 587) },
    imap: normalizeImap(legacyImap),
    passwordEncrypted: typeof legacy?.passwordEncrypted === 'string' ? legacy.passwordEncrypted : '',
  };
  return { ...rest, mailAccounts: [account], mailDefaultId: LEGACY_MAIL_ACCOUNT_ID };
}

function normalizePort(raw: unknown, fallback: number): number {
  const port = Number(raw);
  return Number.isFinite(port) && port > 0 && port <= 65_535 ? Math.floor(port) : fallback;
}

interface MailSignIn {
  address: string;
  auth?: string;
  smtp: { host: string };
  imap: { host: string };
}

export function sameMailSignIn(a: MailSignIn, b: MailSignIn): boolean {
  const same = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
  return same(a.address, b.address) && same(a.smtp.host, b.smtp.host) && same(a.imap.host, b.imap.host)
    && (a.auth ?? 'password') === (b.auth ?? 'password');
}

export function normalizeMailAccounts(raw: unknown): MailAccountConfig[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  const addresses = new Set<string>();
  const accounts: MailAccountConfig[] = [];
  for (const item of raw) {
    const entry = (item && typeof item === 'object') ? (item as Partial<MailAccountConfig>) : {};
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const address = typeof entry.address === 'string' ? entry.address.trim() : '';
    if (!MAIL_ACCOUNT_ID.test(id) || !address || ids.has(id) || addresses.has(address.toLowerCase())) continue;
    ids.add(id);
    addresses.add(address.toLowerCase());
    const smtp = (entry.smtp && typeof entry.smtp === 'object') ? entry.smtp : { host: '', port: 587 };
    accounts.push({
      id,
      address,
      auth: entry.auth === 'microsoft' ? 'microsoft' : 'password',
      password: typeof entry.password === 'string' ? entry.password : '',
      smtp: { host: typeof smtp.host === 'string' ? smtp.host.trim() : '', port: normalizePort(smtp.port, 587) },
      imap: normalizeImap(entry.imap),
    });
  }
  return accounts;
}

export function normalizeImap(raw: unknown): ImapConfig {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<ImapConfig>) : {};
  const port = Number(obj.port);
  return {
    host: typeof obj.host === 'string' ? obj.host.trim() : '',
    port: Number.isFinite(port) && port > 0 && port <= 65_535 ? Math.floor(port) : 993,
  };
}
