import { session } from 'electron';
import type { WebContents } from 'electron';
import type { CookieSource } from './downloader/siteCookies';

export const YOUTUBE_CLEARANCE_PARTITION = 'persist:youtube-clearance';
export const CLEARANCE_COOKIE = 'GOOGLE_ABUSE_EXEMPTION';

const YOUTUBE_ORIGIN = 'https://www.youtube.com/';

export const YOUTUBE_CLEARANCE_COOKIES: CookieSource = { partition: YOUTUBE_CLEARANCE_PARTITION, names: [CLEARANCE_COOKIE] };

function isYoutubeHost(host: string): boolean {
  return host === 'youtube.com' || host.endsWith('.youtube.com');
}

export function isGoogleSorryRedirect(message: string): boolean {
  return /^YouTube redirected to (?:www\.)?google\./.test(message);
}

export interface ClearancePass {
  value: string;
  expires?: number;
}

export function clearanceFromUrl(url: string): ClearancePass | null {
  let raw: string | null;
  try {
    raw = new URL(url).searchParams.get('google_abuse');
  } catch {
    return null;
  }
  if (!raw) return null;
  const [pair = '', ...attributes] = raw.split(';');
  const eq = pair.indexOf('=');
  if (eq < 0 || pair.slice(0, eq).trim() !== CLEARANCE_COOKIE) return null;
  const value = pair.slice(eq + 1).trim();
  if (!value || /[\s;,]/.test(value)) return null;
  const expiresAttr = attributes.map((part) => part.trim()).find((part) => /^expires=/i.test(part));
  const expiresMs = expiresAttr ? Date.parse(expiresAttr.slice('expires='.length)) : Number.NaN;
  return Number.isFinite(expiresMs) ? { value, expires: Math.floor(expiresMs / 1_000) } : { value };
}

async function storePass(pass: ClearancePass): Promise<void> {
  await session.fromPartition(YOUTUBE_CLEARANCE_PARTITION).cookies.set({
    url: YOUTUBE_ORIGIN,
    name: CLEARANCE_COOKIE,
    value: pass.value,
    domain: '.youtube.com',
    path: '/',
    secure: true,
    ...(pass.expires ? { expirationDate: pass.expires } : {}),
  });
}

export async function landedPastGoogleCheck(contents: WebContents): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(contents.getURL());
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || !isYoutubeHost(url.hostname)) return false;
  const pass = clearanceFromUrl(url.href);
  if (pass) await storePass(pass);
  return true;
}

async function currentPass(): Promise<Electron.Cookie | null> {
  const cookies = await session.fromPartition(YOUTUBE_CLEARANCE_PARTITION).cookies.get({ url: YOUTUBE_ORIGIN, name: CLEARANCE_COOKIE });
  return cookies.find((cookie) => cookie.name === CLEARANCE_COOKIE && cookie.value) ?? null;
}

export async function youtubeClearanceCookie(): Promise<string> {
  const pass = await currentPass().catch(() => null);
  return pass ? `${CLEARANCE_COOKIE}=${pass.value}` : '';
}

export async function carryYoutubeClearance(target: Electron.Session): Promise<void> {
  const pass = await currentPass().catch(() => null);
  if (!pass) return;
  await target.cookies.set({
    url: YOUTUBE_ORIGIN,
    name: CLEARANCE_COOKIE,
    value: pass.value,
    domain: '.youtube.com',
    path: '/',
    secure: true,
    ...(pass.expirationDate ? { expirationDate: pass.expirationDate } : {}),
  }).catch(() => {});
}
