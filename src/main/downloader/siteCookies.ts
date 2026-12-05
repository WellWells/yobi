import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { session } from 'electron';
import { SITE_PARTITIONS } from '../siteAccounts';

export interface CookieSource {
  partition: string;
  names?: readonly string[];
}

function cookieLine(cookie: Electron.Cookie, fallbackHost: string): string | null {
  const fields = [cookie.name, cookie.value, cookie.domain ?? '', cookie.path ?? ''];
  if (!cookie.name || fields.some((field) => /[\t\r\n]/.test(field))) return null;
  const bare = (cookie.domain || fallbackHost).replace(/^\./, '');
  if (!bare) return null;
  const hostOnly = cookie.hostOnly ?? !(cookie.domain ?? '').startsWith('.');
  const expires = cookie.session || !cookie.expirationDate ? 0 : Math.floor(cookie.expirationDate);
  return [
    hostOnly ? bare : `.${bare}`,
    hostOnly ? 'FALSE' : 'TRUE',
    cookie.path || '/',
    cookie.secure ? 'TRUE' : 'FALSE',
    String(expires),
    cookie.name,
    cookie.value,
  ].join('\t');
}

export function netscapeCookies(cookies: readonly Electron.Cookie[], url: string): string {
  const host = new URL(url).hostname;
  const lines = cookies.map((cookie) => cookieLine(cookie, host)).filter((line): line is string => line !== null);
  return `${['# Netscape HTTP Cookie File', ...lines].join('\n')}\n`;
}

export async function writeCookieFile(source: CookieSource, url: string, dir: string): Promise<string | null> {
  if (SITE_PARTITIONS.includes(source.partition)) throw new Error('a sign-in\'s cookies never go to yt-dlp');
  const all = await session.fromPartition(source.partition).cookies.get({ url });
  const cookies = source.names ? all.filter((cookie) => source.names?.includes(cookie.name)) : all;
  if (cookies.length === 0) return null;
  const file = path.join(dir, `cookies-${randomUUID()}.txt`);
  await fs.writeFile(file, netscapeCookies(cookies, url), { mode: 0o600, flag: 'wx' });
  return file;
}

export async function withCookieFile<T>(
  source: CookieSource | undefined,
  url: string,
  dir: string,
  run: (cookieFile: string | undefined) => Promise<T>,
): Promise<T> {
  const file = source ? await writeCookieFile(source, url, dir) : null;
  try {
    return await run(file ?? undefined);
  } finally {
    if (file) await fs.rm(file, { force: true }).catch(() => {});
  }
}
