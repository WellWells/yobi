import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, parse, resolve } from 'node:path';
import { LineError } from './errors';

const RESERVED_CHARS = '<>:"|?*';

let tempCounter = 0;

export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as { cause?: unknown }).cause;
  return cause instanceof Error && cause.message ? `${err.message} (${cause.message})` : err.message;
}

export async function hashFile(path: string): Promise<{ sha256: string; bytes: number }> {
  const h = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    h.update(chunk as Buffer);
    bytes += (chunk as Buffer).length;
  }
  return { sha256: h.digest('hex'), bytes };
}

export async function ensureOutputDir(dir: string): Promise<string> {
  const abs = resolve(dir);
  try {
    await mkdir(abs, { recursive: true });
  } catch (err) {
    throw new LineError('INVALID_ARGUMENT', `cannot create output directory: ${errorText(err)}`);
  }
  return abs;
}

export async function writeMediaFile(dir: string, name: string, bytes: Buffer): Promise<{ path: string; failure: string }> {
  const temp = join(dir, `.yobi-preview-${process.pid}-${tempCounter++}.part`);
  try {
    await writeFile(temp, bytes, { flag: 'wx' });
    return { path: await placeDownload(temp, join(dir, name), { onlyFiles: true }), failure: '' };
  } catch (err) {
    await rm(temp, { force: true }).catch(() => undefined);
    return { path: join(dir, name), failure: `write failed: ${errorText(err)}` };
  }
}

export function safeFileName(raw: string): string {
  const cut = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'));
  let name = cut >= 0 ? raw.slice(cut + 1) : raw;
  name = Array.from(name, (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f || RESERVED_CHARS.includes(ch) ? '_' : ch;
  }).join('');
  name = name.replace(/[. ]+$/, '');
  if (!name) return '';
  const stem = name.split('.')[0].replace(/ +$/, '').toUpperCase();
  const device = stem === 'CON' || stem === 'PRN' || stem === 'AUX' || stem === 'NUL'
    || (stem.length === 4 && (stem.startsWith('COM') || stem.startsWith('LPT')) && stem[3] >= '1' && stem[3] <= '9');
  return device ? `_${name}` : name;
}

const HEIC_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

function isoExt(brand: string): string {
  if (brand.startsWith('M4A')) return '.m4a';
  if (brand === 'qt  ') return '.mov';
  if (HEIC_BRANDS.has(brand)) return '.heic';
  return brand === 'avif' || brand === 'avis' ? '.avif' : '.mp4';
}

export function sniffExt(b: Buffer): string {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'))) return '.png';
  if (b.length >= 6 && ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('latin1'))) return '.gif';
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  return b.length >= 12 && b.subarray(4, 8).toString('latin1') === 'ftyp' ? isoExt(b.subarray(8, 12).toString('latin1')) : '.bin';
}

function fileStamp(sentAt: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})[+-]\d{2}:\d{2}$/.exec(sentAt);
  return m ? `${m[1]}${m[2]}${m[3]}-${m[4]}${m[5]}${m[6]}` : sentAt;
}

export function downloadFileName(sentAt: string, id: string, fileName: string, bytes: Buffer): string {
  const name = safeFileName(fileName);
  return name ? `${fileStamp(sentAt)}_${id}_${name}` : `${fileStamp(sentAt)}_${id}${sniffExt(bytes)}`;
}

export async function placeDownload(temp: string, dst: string, opts: { onlyFiles?: boolean } = {}): Promise<string> {
  const { dir, name, ext } = parse(dst);
  const fresh = await hashFile(temp);
  for (let n = 1; ; n++) {
    const path = n === 1 ? dst : join(dir, `${name} (${n})${ext}`);
    const size = await stat(path).then((s) => s.size, () => -1);
    if (size < 0) {
      await rename(temp, path);
      return path;
    }
    if (opts.onlyFiles && !(await lstat(path)).isFile()) throw new Error(`${basename(path)} is in the way and is not a file`);
    if (size === fresh.bytes && (await hashFile(path)).sha256 === fresh.sha256) {
      await rm(temp, { force: true });
      return path;
    }
  }
}

export function previewFileName(sentAt: string, id: string, bytes: Buffer): string {
  return `${fileStamp(sentAt)}_${id}${sniffExt(bytes)}`;
}
