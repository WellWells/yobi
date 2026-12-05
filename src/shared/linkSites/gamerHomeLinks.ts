const DESKTOP_HOST = 'home.gamer.com.tw';
const PHONE_HOST = 'm.gamer.com.tw';
const DESKTOP_PATH = /^\/(?:artwork|creationDetail)\.php$/;
const PHONE_PATH = /^\/home\/creationDetail\.php$/;
const SERIAL = /^[1-9]\d{0,11}$/;

export interface GamerHomeLink {
  id: string;
  author: string;
  url: string;
}

export function gamerHomeUrl(serial: string): string {
  return `https://${DESKTOP_HOST}/artwork.php?sn=${serial}`;
}

export function parseGamerHomeUrl(raw: string): GamerHomeLink | null {
  const trimmed = raw.trim();
  if (!/gamer\.com\.tw\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const onDesktop = url.hostname === DESKTOP_HOST && DESKTOP_PATH.test(url.pathname);
  const onPhone = url.hostname === PHONE_HOST && PHONE_PATH.test(url.pathname);
  if (!onDesktop && !onPhone) return null;
  const serial = url.searchParams.get('sn') ?? '';
  if (!SERIAL.test(serial)) return null;
  return { id: serial, author: '', url: gamerHomeUrl(serial) };
}

export function isGamerHomeHost(host: string): boolean {
  const lower = host.toLowerCase();
  return lower === DESKTOP_HOST || lower === PHONE_HOST;
}
