import AdmZip from 'adm-zip';
import { FlowUserError } from '../flow/userError';
import { fetchStoreFile } from '../stickerStore/storeFetch';
import type { FetchDeps } from '../stickerStore/storeFetch';

/*
 * A LINE theme's pictures. Its files sit on the theme CDN under its id split into folders and the
 * version the shop page names; the iOS package holds every picture as a clean @2x PNG (the
 * Android one's are 9-patches with black guide borders). Only the pictures are read from it, by
 * exact folder and a name that cannot climb out, and nothing in it is ever written where it says.
 */

const THEME_CDN = ['shop.line-scdn.net'] as const;
/** The package measured is 416 KB; this only stops a server that sends without end. */
export const THEME_ZIP_MAX_BYTES = 50_000_000;
const IMAGE_ENTRY = /^images\/(?:timeline\/)?[A-Za-z0-9_.@-]+\.png$/;

export interface ThemeImage {
  /** The picture's name in the package (`images/…png`), which the clean zip keeps. */
  name: string;
  data: Buffer;
}

export function themeAssetBase(id: string, version: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new Error(`Not a LINE theme id: ${id}`);
  if (!/^\d{1,6}$/.test(version)) throw new Error(`Not a LINE theme version: ${version}`);
  return `https://shop.line-scdn.net/themeshop/v1/products/${id.slice(0, 2)}/${id.slice(2, 4)}/${id.slice(4, 6)}/${id}/${version}`;
}

export function THEME_ZIP_URL(id: string, version: string): string {
  return `${themeAssetBase(id, version)}/IOS/theme.zip`;
}

/** The package's pictures, sorted by name; every other entry is left unread. */
export function themeImageEntries(zip: AdmZip): ThemeImage[] {
  return zip.getEntries()
    .filter((entry) => !entry.isDirectory && IMAGE_ENTRY.test(entry.entryName) && !entry.entryName.includes('..'))
    .map((entry) => ({ name: entry.entryName, data: entry.getData() }))
    .filter((image) => image.data.length > 0)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** The theme's pictures from its iOS package; a 404 is a theme the shop does not have. */
export async function downloadThemeImages(id: string, version: string, deps: FetchDeps = {}): Promise<ThemeImage[]> {
  const body = await fetchStoreFile(THEME_ZIP_URL(id, version), {
    ...deps,
    store: 'LINE',
    hosts: THEME_CDN,
    maxBytes: THEME_ZIP_MAX_BYTES,
    notFound: () => new FlowUserError('flow.error.lineThemeNotFound', {}, `LINE has no theme ${id} version ${version}`),
  });
  const images = themeImageEntries(new AdmZip(body));
  if (images.length === 0) throw new Error(`LINE theme ${id}: the download holds no pictures`);
  return images;
}
