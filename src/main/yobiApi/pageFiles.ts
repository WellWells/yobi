import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { WEB_LOOK_ID } from '../../shared/webApp';
import type { WebLook } from '../../shared/webApp';

const zip = promisify(gzip);

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

const ASSET = /^\/assets\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const FOREVER = 'public, max-age=31536000, immutable';

export interface PageFile {
  type: string;
  body: Buffer;
  zipped?: Buffer;
  headers: Record<string, string>;
}

export const PAGE_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self' https://tiles.openfreemap.org",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

async function readPageFile(root: string, relative: string, headers: Record<string, string>, look?: string): Promise<PageFile | null> {
  const type = TYPES[path.extname(relative)];
  if (!type) return null;
  const file = await fs.readFile(path.join(root, relative)).catch(() => null);
  if (!file) return null;
  const body = look === undefined ? file : withLook(file, look);
  return { type, body, headers, ...(/^(?:text|application)\//.test(type) ? { zipped: await zip(body) } : {}) };
}

function withLook(page: Buffer, look: string): Buffer {
  const element = `<script type="application/json" id="${WEB_LOOK_ID}">${look.replaceAll('<', '\\u003c')}</script>`;
  return Buffer.from(page.toString().replace('</head>', () => `${element}</head>`));
}

export function pageFiles(root: string, look: () => WebLook): (urlPath: string) => Promise<PageFile | null> {
  const assets = new Map<string, Promise<PageFile | null>>();
  let page: { version: string; file: Promise<PageFile | null> } | null = null;
  return async (urlPath) => {
    if (urlPath === '/') {
      const stat = await fs.stat(path.join(root, 'web.html')).catch(() => null);
      if (!stat) return null;
      const words = JSON.stringify(look());
      const version = `${stat.mtimeMs}-${stat.size}-${words}`;
      if (page?.version !== version) page = { version, file: readPageFile(root, 'web.html', { 'content-security-policy': PAGE_POLICY }, words) };
      const file = await page.file;
      if (!file && page?.version === version) page = null;
      return file;
    }
    if (!ASSET.test(urlPath)) return null;
    const known = assets.get(urlPath);
    if (known) return known;
    const names = await fs.readdir(path.join(root, 'assets')).catch((): string[] => []);
    if (!names.includes(path.posix.basename(urlPath))) return null;
    const reading = assets.get(urlPath) ?? readPageFile(root, urlPath.slice(1), { 'cache-control': FOREVER });
    assets.set(urlPath, reading);
    const file = await reading.catch(() => null);
    if (!file) assets.delete(urlPath);
    return file;
  };
}
