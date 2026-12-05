export type CalDavProviderId = 'icloud' | 'fastmail' | 'nextcloud' | 'yahoo' | 'custom';

export interface CalDavProvider {
  id: CalDavProviderId;
  server: string;
  helpUrl?: string;
}

export const CALDAV_PROVIDERS: readonly CalDavProvider[] = [
  { id: 'icloud', server: 'https://caldav.icloud.com/', helpUrl: 'https://support.apple.com/102654' },
  { id: 'fastmail', server: 'https://caldav.fastmail.com/', helpUrl: 'https://www.fastmail.help/hc/en-us/articles/1500000278342' },
  { id: 'nextcloud', server: '' },
  { id: 'yahoo', server: 'https://caldav.calendar.yahoo.com/', helpUrl: 'https://help.yahoo.com/kb/SLN15241.html' },
  { id: 'custom', server: '' },
];

export function findCalDavProvider(id: string): CalDavProvider {
  return CALDAV_PROVIDERS.find((provider) => provider.id === id) ?? CALDAV_PROVIDERS[CALDAV_PROVIDERS.length - 1];
}

export interface CalDavAccountSummary {
  id: string;
  provider: CalDavProviderId;
  username: string;
  server: string;
  host: string;
  unreadable: boolean;
  mailbox: string;
  mailAccountId: string;
  calendars: CalDavCalendarSummary[];
}

export interface CalDavCalendarSummary {
  id: string;
  name: string;
  writable: boolean;
  color: string;
}

export interface CalDavAccountInput {
  id?: string;
  provider: CalDavProviderId;
  server: string;
  username: string;
  password: string;
  mailAccountId?: string;
}

export type CalDavSaveError =
  | 'auth' | 'unreachable' | 'tls' | 'notCalDav' | 'noCalendars' | 'insecure'
  | 'server' | 'username' | 'password' | 'duplicate' | 'missing' | 'mailbox' | 'other';

export type CalDavSaveResult =
  | { ok: true; id: string; accounts: CalDavAccountSummary[] }
  | { ok: false; error: CalDavSaveError };

export type CalDavRefreshResult =
  | { ok: true; accounts: CalDavAccountSummary[] }
  | { ok: false; error: CalDavSaveError; accounts: CalDavAccountSummary[] };

export interface MailCalendarServer {
  provider: CalDavProviderId;
  server: string;
}

export function calDavServerForMailbox(address: string, imapHost: string): MailCalendarServer | null {
  const domain = address.slice(address.lastIndexOf('@') + 1).trim().toLowerCase();
  const host = imapHost.trim().toLowerCase();
  const server = (id: CalDavProviderId): MailCalendarServer => ({ provider: id, server: findCalDavProvider(id).server });
  if (['icloud.com', 'me.com', 'mac.com'].includes(domain) || host === 'imap.mail.me.com') return server('icloud');
  if (/^(yahoo\.com(\.tw)?|ymail\.com|rocketmail\.com)$/.test(domain) || host === 'imap.mail.yahoo.com') return server('yahoo');
  if (/^fastmail\.(com|fm)$/.test(domain) || host === 'imap.fastmail.com') return server('fastmail');
  return null;
}

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return host === 'localhost' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host);
}

export function normalizeCalDavServer(raw: string): string | 'insecure' {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) return 'insecure';
  if (url.username || url.password) return '';
  url.hash = '';
  url.search = '';
  if (!url.pathname.endsWith('/')) url.pathname = `${url.pathname}/`;
  return url.toString();
}

export interface CalDavLinkableMailbox {
  id: string;
  address: string;
  provider: CalDavProviderId;
}

export interface CalDavSnapshot {
  accounts: CalDavAccountSummary[];
  mailboxes: CalDavLinkableMailbox[];
}
