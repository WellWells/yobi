import { ClipboardItem, clipboard } from 'electron';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import { randomBytes } from 'node:crypto';
import AdmZip from 'adm-zip';
import { captureRidesAsImage } from '../shared/types';
import { sendLog } from './helpers';

const STAGE_DIR = 'yobi-clipboard';
const STAGE_TTL_MS = 24 * 60 * 60 * 1_000;

export function zipSingleFile(buffer: Buffer, entryName: string): Buffer {
  const zip = new AdmZip();
  zip.addFile(entryName, buffer);
  return zip.toBuffer();
}

export function clipboardStageRoot(): string {
  return path.join(os.tmpdir(), STAGE_DIR);
}

async function stageForClipboard(bytes: Buffer, fileName: string): Promise<string> {
  const root = clipboardStageRoot();
  const dir = path.join(root, randomBytes(6).toString('hex'));
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  await fs.writeFile(filePath, bytes);
  void pruneStage(root);
  return filePath;
}

async function pruneStage(root: string): Promise<void> {
  const cutoff = Date.now() - STAGE_TTL_MS;
  const entries = await fs.readdir(root).catch(() => [] as string[]);
  await Promise.all(entries.map(async (entry) => {
    const full = path.join(root, entry);
    const stat = await fs.stat(full).catch(() => null);
    if (!stat || stat.mtimeMs >= cutoff) return;
    await fs.rm(full, { recursive: true, force: true }).catch(() => {});
  }));
}

function fileUriList(filePath: string): string {
  return `${pathToFileURL(filePath).href}\r\n`;
}

export async function writeFilesToClipboard(filePaths: readonly string[]): Promise<void> {
  if (filePaths.length === 0) return;
  await clipboard.write([new ClipboardItem({ 'text/uri-list': filePaths.map(fileUriList).join('') })]);
}

export type ClipboardCopyOutcome = 'ok' | 'fileOnly' | 'unverified';

export const PNG_LANDED_TYPES = [
  'image/png',
  'electron application/osclipboard;format="Apple PNG pasteboard type"',
] as const;

export function resolveCopyOutcome(
  landedTypes: readonly string[],
  wantsImage: boolean,
): ClipboardCopyOutcome {
  if (!landedTypes.includes('text/uri-list')) return 'unverified';
  const pictureLanded = PNG_LANDED_TYPES.some((type) => landedTypes.includes(type));
  if (wantsImage && !pictureLanded) return 'fileOnly';
  return 'ok';
}

async function landedTypes(): Promise<string[]> {
  const items = await clipboard.read().catch(() => []);
  return items.flatMap((item) => item.types);
}

export async function writeCaptureToClipboard(
  buffer: Buffer,
  ext: string,
  fileStem: string,
  zip: boolean,
): Promise<ClipboardCopyOutcome> {
  const outExt = zip ? 'zip' : ext;
  const bytes = zip ? zipSingleFile(buffer, `${fileStem}.${ext}`) : buffer;
  const tmpPath = await stageForClipboard(bytes, `${fileStem}.${outExt}`);

  const asImage = captureRidesAsImage(ext, zip);
  const entry: Record<string, Blob | string> = { 'text/uri-list': fileUriList(tmpPath) };
  if (asImage) entry['image/png'] = new Blob([new Uint8Array(bytes)], { type: 'image/png' });

  await clipboard.write([new ClipboardItem(entry)]);

  const landed = await landedTypes();
  const outcome = resolveCopyOutcome(landed, asImage);
  if (outcome === 'ok') {
    sendLog(
      `📋 ${outExt.toUpperCase()} copied to clipboard${asImage ? ' as an image and' : ' as'} `
      + `a file: ${tmpPath}`,
    );
    return outcome;
  }
  sendLog(
    `⚠️ ${outExt.toUpperCase()} written to the clipboard, but it read back `
    + `[${landed.join(', ') || 'nothing'}] — the file is at ${tmpPath}`,
  );
  return outcome;
}
