import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { config } from '../config';
import { Mutex } from '../flow/lanes';
import { sendLog } from '../helpers';
import { getLangCache, t } from '../i18n';
import { writeFileAtomic } from '../atomicWrite';
import { recordDownloads, yobiDownloadsDir } from '../downloadsCache';
import { reserveName } from '../flow/skills/savedDownloads';
import { formatByteSize } from '../../shared/byteSize';
import { compressionOptions, isImageFile } from '../../shared/imageTools';
import type { ImageOptions } from '../../shared/imageTools';
import { PICTURE_MAX_BYTES } from './picture';
import { encodeImage, imageHeader, ImageToolError } from './imageEncoder';

export interface ImageResult {
  path: string;
  width: number;
  height: number;
  originalBytes: number;
  bytes: number;
  format: string;
  targetMet: boolean;
  unchanged: boolean;
}

export function imageHelpText(kind: 'help' | 'formats' | 'invalid' | 'disabled' | 'failed' | 'missing' | 'choose'): string {
  return t(getLangCache(), `imageTools.${kind}`);
}

export function imageErrorText(error: unknown): string {
  return error instanceof ImageToolError ? t(getLangCache(), `imageTools.${error.code}`) : imageHelpText('failed');
}

export function imageResultText(result: ImageResult): string {
  const summary = t(getLangCache(), result.bytes > result.originalBytes ? 'imageTools.larger' : 'imageTools.result', {
    format: result.format.toUpperCase(), width: String(result.width), height: String(result.height),
    before: formatByteSize(result.originalBytes), after: formatByteSize(result.bytes),
    percent: String(Math.round(100 * Math.abs(1 - result.bytes / result.originalBytes))),
  });
  if (!result.targetMet) return `${summary} · ${t(getLangCache(), 'imageTools.target')}`;
  return result.unchanged ? `${summary} · ${t(getLangCache(), 'imageTools.unchanged')}` : summary;
}

export async function compressCapture(input: Buffer, format: 'webp' | 'png', compression: string): Promise<Buffer> {
  const options = compressionOptions(compression);
  if (!options) throw new ImageToolError('invalid');
  if (options.preset === 'original') return input;
  const result = await conversions.runExclusive(() => encodeImage(input, { ...options, format }));
  const data = format === 'png' && result.data.length >= input.length && options.preset !== 'max' ? input : result.data;
  if (options.targetBytes && data.length > options.targetBytes) throw new ImageToolError('target');
  return data;
}

async function readImage(file: string): Promise<Buffer> {
  const handle = await fs.open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > PICTURE_MAX_BYTES || !stat.size) throw new ImageToolError('size');
    const data = Buffer.alloc(stat.size);
    let pos = 0;
    while (pos < data.length) {
      const { bytesRead } = await handle.read(data, pos, data.length - pos);
      if (!bytesRead) throw new ImageToolError('failed');
      pos += bytesRead;
    }
    return data;
  } finally {
    await handle.close();
  }
}

const conversions = new Mutex();

export function processImageFile(file: string, options: ImageOptions, signal?: AbortSignal, transient = false): Promise<ImageResult> {
  return conversions.runExclusive(() => convertFile(file, options, signal, transient), signal);
}

async function convertFile(file: string, options: ImageOptions, signal?: AbortSignal, transient = false): Promise<ImageResult> {
  signal?.throwIfAborted();
  const input = await readImage(file);
  const source = imageHeader(input);
  const result = await encodeImage(input, options, signal);
  signal?.throwIfAborted();
  const free = !options.format || Boolean(options.preset && options.format === source.format);
  const unchanged = !['svg', 'ico', 'bmp'].includes(source.format) && free && !options.width && !options.height && !options.quality &&
    result.data.length >= input.length && result.width === source.width && result.height === source.height;
  const { width, height, format } = unchanged ? source : result;
  const data = unchanged ? input : result.data;
  const targetMet = !options.targetBytes || data.length <= options.targetBytes;
  const dir = yobiDownloadsDir();
  await fs.mkdir(dir, { recursive: true });
  const stem = path.parse(file).name.replace(/[. ]+$/, '').slice(0, 80) || 'image';
  const output = path.join(dir, await reserveName(dir, `${stem}-${unchanged ? 'original' : 'out'}.${format}`));
  try {
    signal?.throwIfAborted();
    await writeFileAtomic(output, data);
    signal?.throwIfAborted();
    if (transient) await recordDownloads([output]);
    await markProcessed(output);
    return { path: output, width, height, format, originalBytes: input.length, bytes: data.length, targetMet, unchanged };
  } catch (error) {
    await fs.rm(output, { force: true }).catch(() => {});
    throw error;
  }
}

interface Upstream {
  mode: string;
  source: string;
  stamp: string;
}

const processed = new Map<string, { id: string; upstream?: Upstream }>();
const recent = new Map<string, { output: string; stamp: string; until: number }>();
const CACHE_LIMIT = 128;

async function stamp(file: string): Promise<string> {
  const stat = await fs.lstat(file);
  if (!stat.isFile()) throw new ImageToolError('unsupported');
  return [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
}

async function markProcessed(file: string, upstream?: Upstream): Promise<void> {
  const id = await stamp(file);
  if (processed.size >= CACHE_LIMIT) processed.delete(processed.keys().next().value!);
  processed.set(file, { id, upstream });
}

export async function prepareImageOutput(file: string, compression?: string, signal?: AbortSignal): Promise<string> {
  if (!compression || !isImageFile(file)) return file;
  if (compression === 'original') {
    await markProcessed(file);
    return file;
  }
  const options = compressionOptions(compression);
  if (!options) throw new ImageToolError('invalid');
  const upstream = { mode: compression, source: file, stamp: await stamp(file) };
  const result = await processImageFile(file, { ...options, format: 'original' }, signal);
  await markProcessed(result.path, upstream);
  if (!result.targetMet) throw new ImageToolError('target');
  return result.path;
}

export async function keepAsMade(files: readonly string[]): Promise<void> {
  for (const file of files) {
    if (isImageFile(file)) await markProcessed(file).catch(() => {});
  }
}

const deliveries = new Mutex();

export async function prepareBotImage(file: string, compression?: string, signal?: AbortSignal): Promise<string> {
  if (!isImageFile(file)) return file;
  signal?.throwIfAborted();
  return deliveries.runExclusive(() => deliveryFile(file, compression, signal), signal);
}

async function deliveryFile(file: string, compression?: string, signal?: AbortSignal): Promise<string> {
  const mode = compression || config.builtinCommands?.imageCompression || 'optimized';
  const done = processed.get(file);
  if (done && done.id === await stamp(file)) {
    if (!compression || mode === done.upstream?.mode) return file;
    if (done.upstream) {
      if (await stamp(done.upstream.source) !== done.upstream.stamp) throw new ImageToolError('failed');
      file = done.upstream.source;
    }
  }
  if (mode === 'original') return file;
  const preset = compressionOptions(mode);
  if (!preset) throw new ImageToolError('invalid');
  if (mode === 'optimized' && !/\.(?:jpe?g|jfif|png|webp)$/i.test(file)) return file;
  const options: ImageOptions = mode === 'optimized' && /\.png$/i.test(file) ? { ...preset, format: 'png' } : preset;
  const id = await stamp(file);
  const key = JSON.stringify([file, id, mode]);
  const cached = recent.get(key);
  if (cached && cached.until > Date.now() && await stamp(cached.output).catch(() => '') === cached.stamp) return cached.output;
  try {
    const result = await processImageFile(file, options, signal, true);
    if (!result.targetMet) throw new ImageToolError('target');
    if (recent.size >= CACHE_LIMIT) recent.delete(recent.keys().next().value!);
    recent.set(key, { output: result.path, stamp: await stamp(result.path), until: Date.now() + 300_000 });
    return result.path;
  } catch (error) {
    signal?.throwIfAborted();
    if (compression && preset.targetBytes) throw error;
    sendLog(`⚠️ [image] ${path.basename(file)} sent as it is: ${error instanceof Error ? error.message : String(error)}`);
    return file;
  }
}
