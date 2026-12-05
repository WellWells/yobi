const APP_STORE_HOST = 'apps.apple.com';
const APP_PATH = /^\/(?:([a-z]{2})\/)?app\/(?:[^/]+\/)?id(\d{1,15})\/?$/i;

export interface AppStoreLink {
  url: string;
  id: string;
  storefront: string;
}

export function parseAppStoreUrl(raw: string): AppStoreLink | null {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.hostname.toLowerCase() !== APP_STORE_HOST) return null;
  const match = APP_PATH.exec(url.pathname);
  if (!match) return null;
  const storefront = (match[1] ?? '').toLowerCase();
  const id = match[2];
  return { url: `https://${APP_STORE_HOST}/${storefront ? `${storefront}/` : ''}app/id${id}`, id, storefront };
}
