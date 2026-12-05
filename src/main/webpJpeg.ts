import * as fs from 'node:fs/promises';
import { fitLongEdge, parseImageSize, sniffImageFormat } from './imageSize';

export type WebpDecoder = (bytes: Buffer, width: number, height: number, quality: number) => Promise<Buffer>;

const MAX_PIXELS = 40_000_000;
const HEADER_BYTES = 32;

async function readHeader(file: string): Promise<Buffer> {
  const handle = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(HEADER_BYTES);
    const { bytesRead } = await handle.read(buf, 0, HEADER_BYTES, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export async function webpFileAsJpeg(file: string, decode: WebpDecoder, maxEdge: number, quality: number): Promise<Buffer | null> {
  const header = await readHeader(file);
  if (sniffImageFormat(header) !== 'webp') return null;
  const size = parseImageSize(header);
  if (!size || size.width <= 0 || size.height <= 0) throw new Error('the WebP declares no size');
  if (size.width * size.height > MAX_PIXELS) throw new Error(`the WebP is ${size.width}×${size.height}, too large to decode`);
  return decode(await fs.readFile(file), ...fitLongEdge(size.width, size.height, maxEdge), quality);
}
