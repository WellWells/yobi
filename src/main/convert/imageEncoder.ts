import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { imageSize } from 'image-size';
import type { ImageOptions } from '../../shared/imageTools';
import { IMAGE_FORMATS } from '../../shared/imageTools';
import { PICTURE_MAX_BYTES, PICTURE_MAX_SIDE, withPage } from './picture';

export class ImageToolError extends Error {
  constructor(readonly code: 'animated' | 'size' | 'unsupported' | 'target' | 'invalid' | 'failed') {
    super(`Image conversion: ${code}`);
  }
}

const MAX_PIXELS = 32_000_000;

function animatedGif(bytes: Buffer): boolean {
  let frames = 0;
  let p = 13 + ((bytes[10] & 128) ? 6 << (bytes[10] & 7) : 0);
  while (p < bytes.length) {
    const type = bytes[p++];
    if (type === 0x3b) break;
    if (type === 0x2c) {
      if (++frames > 1) return true;
      const flags = bytes[p + 8];
      p += 10 + ((flags & 128) ? 6 << (flags & 7) : 0);
    } else if (type === 0x21) p++;
    else throw new ImageToolError('unsupported');
    while (p < bytes.length && bytes[p]) p += 1 + bytes[p];
    p++;
  }
  return false;
}

export function imageHeader(bytes: Buffer) {
  if (bytes.length > PICTURE_MAX_BYTES) throw new ImageToolError('size');
  let header;
  try {
    header = imageSize(bytes);
  } catch {
    throw new ImageToolError('unsupported');
  }
  const { width, height, type } = header;
  if (!type || !['jpg', 'png', 'webp', 'gif', 'avif', 'heif', 'bmp', 'ico', 'svg'].includes(type)) throw new ImageToolError('unsupported');
  if (!width || !height || Math.max(width, height) > PICTURE_MAX_SIDE || width * height > MAX_PIXELS) throw new ImageToolError('size');
  const format = type === 'heif' ? 'avif' : type;
  const animated = (format === 'gif' && animatedGif(bytes)) ||
    (format === 'png' && bytes.includes('acTL') && bytes.indexOf('acTL') < bytes.indexOf('IDAT')) ||
    (format === 'webp' && bytes.toString('ascii', 12, 16) === 'VP8X' && !!(bytes[20] & 2)) ||
    (format === 'avif' && bytes.subarray(0, 64).includes('avis'));
  const mime = format === 'jpg' ? 'image/jpeg' : format === 'svg' ? 'image/svg+xml' : `image/${format}`;
  const rotated = (header.orientation ?? 1) >= 5;
  const alpha = (format === 'png' && ([4, 6].includes(bytes[25]) || bytes.includes('tRNS'))) ||
    (format === 'webp' && (bytes.toString('ascii', 12, 16) === 'VP8L' || (bytes.toString('ascii', 12, 16) === 'VP8X' && !!(bytes[20] & 16))));
  return { format, mime, animated, alpha, width: rotated ? height : width, height: rotated ? width : height };
}

export function imagePlan(header: ReturnType<typeof imageHeader>, options: ImageOptions) {
  const max = options.preset === 'max';
  const cap = max && !options.width && !options.height ? 1_600 : PICTURE_MAX_SIDE;
  const scale = Math.min(1, (options.width ?? cap) / header.width, (options.height ?? cap) / header.height);
  const width = Math.max(1, Math.round(header.width * scale));
  const height = Math.max(1, Math.round(header.height * scale));
  const format = options.format === 'original' ? header.format : options.format ??
    (max ? 'webp' : header.format === 'jpg' ? 'jpg' : header.format === 'png' && !header.alpha && !options.targetBytes && !options.quality ? 'png' : 'webp');
  if (!IMAGE_FORMATS.some((value) => value === format) || format === 'original') throw new ImageToolError('unsupported');
  const ext = format === 'browserjpeg' ? 'jpg' : format === 'browserpng' ? 'png' : format;
  if (options.quality && ['png', 'gif', 'qoi'].includes(ext)) throw new ImageToolError('invalid');
  const quality = options.quality ?? (options.targetBytes ? 95 : ext === 'jpg' ? (max ? 65 : 82) : ext === 'avif' ? (max ? 35 : 50) : (max ? 60 : 80));
  const lossless = !options.format && !max && !options.targetBytes && !options.quality && format === 'webp' && (header.alpha || header.format !== 'webp');
  return { width, height, format, ext, quality, lossless, targetBytes: options.targetBytes };
}

export async function encodeImage(input: Buffer, options: ImageOptions, signal?: AbortSignal) {
  const header = imageHeader(input);
  if (header.animated) throw new ImageToolError('animated');
  const plan = imagePlan(header, options);
  const { width, height, format, ext } = plan;
  const dir = path.join(__dirname, 'codecs');
  const binaries: Record<string, string> = {};
  for (const name of [format, ...(['jxl', 'qoi', 'wp2'].includes(format) ? [`${format}Dec`] : [])]) {
    if (['browserjpeg', 'browserpng', 'gif'].includes(name)) continue;
    binaries[name] = await fs.readFile(path.join(dir, `${name}.wasm`), 'base64');
  }
  const script = await fs.readFile(path.join(dir, 'image.txt'), 'utf8');
  const encoded = await withPage(async (win) => {
    await win.webContents.executeJavaScript(script);
    const args = { ...plan, data: input.toString('base64'), mime: header.mime, binaries };
    return await win.webContents.executeJavaScript(`window.convertLocalImage(${JSON.stringify(args)})`) as string;
  }, signal);
  const data = Buffer.from(encoded, 'base64');
  if (!data.length || data.length > PICTURE_MAX_BYTES) throw new ImageToolError('size');
  const signature = data.subarray(0, 16);
  const valid = ext === 'jxl' ? (signature.readUInt16BE() === 0xff0a || signature.includes('JXL ')) :
    ext === 'qoi' ? signature.toString('ascii', 0, 4) === 'qoif' :
    ext === 'wp2' ? signature.toString('hex', 0, 3) === 'f4ff6f' : imageHeader(data).format === ext;
  if (!valid) throw new ImageToolError('failed');
  return { data, width, height, format: ext };
}
