const PLAY_HOST = 'play.google.com';
const DETAILS_PATH = /^\/store\/apps\/details\/?(?:[^/]+\/?)?$/;
const PACKAGE = /^[A-Za-z][\w]*(?:\.[A-Za-z_][\w]*)+$/;
const REGION = /^[A-Za-z]{2}$/;

export interface PlayLink {
  url: string;
  id: string;
  region: string;
}

export function parsePlayUrl(raw: string): PlayLink | null {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.hostname.toLowerCase() !== PLAY_HOST || !DETAILS_PATH.test(url.pathname)) return null;
  const id = url.searchParams.get('id') ?? '';
  if (!PACKAGE.test(id) || id.length > 150) return null;
  const gl = url.searchParams.get('gl') ?? '';
  const region = REGION.test(gl) ? gl.toLowerCase() : '';
  return { url: playAppUrl(id, region), id, region };
}

export function playAppUrl(id: string, region: string): string {
  return `https://${PLAY_HOST}/store/apps/details?id=${id}${region ? `&gl=${region.toUpperCase()}` : ''}`;
}
