import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export interface WebpFrame {
  data: Buffer;
  durationMs: number;
}

export interface WebpAnimation {
  width: number;
  height: number;
  frames: WebpFrame[];
}

export class UnsupportedWebpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedWebpError';
  }
}

const MAX_FRAMES = 1_000;
const SHORTEST_FRAME_MS = 10;
const DEFAULT_FRAME_MS = 100;

const VP8X_ANIMATION = 0x02;
const VP8X_ALPHA = 0x10;
const ANMF_DISPOSE = 0x01;
const ANMF_NO_BLEND = 0x02;

interface Chunk {
  tag: string;
  body: Buffer;
}

function uint24(data: Buffer, at: number): number {
  return data.readUIntLE(at, 3);
}

function chunks(data: Buffer, start: number, end: number): Chunk[] {
  const found: Chunk[] = [];
  let at = start;
  while (at + 8 <= end) {
    const tag = data.toString('latin1', at, at + 4);
    const size = data.readUInt32LE(at + 4);
    if (at + 8 + size > end) throw new UnsupportedWebpError(`The WebP's ${tag} chunk runs past the end of the file`);
    found.push({ tag, body: data.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size % 2);
  }
  return found;
}

function webpChunks(data: Buffer): Chunk[] | null {
  if (data.length < 20 || data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WEBP') return null;
  const end = Math.min(data.length, 8 + data.readUInt32LE(4));
  return chunks(data, 12, end);
}

export function isAnimatedWebp(data: Buffer): boolean {
  try {
    const first = webpChunks(data)?.[0];
    return first?.tag === 'VP8X' && first.body.length >= 10 && ((first.body[0] ?? 0) & VP8X_ANIMATION) !== 0;
  } catch {
    return false;
  }
}

function riffChunk(tag: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(tag, 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body, body.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

function stillWebp(width: number, height: number, image: readonly Chunk[]): Buffer {
  const header = Buffer.alloc(10);
  header[0] = image.some((chunk) => chunk.tag === 'ALPH' || chunk.tag === 'VP8L') ? VP8X_ALPHA : 0;
  header.writeUIntLE(width - 1, 4, 3);
  header.writeUIntLE(height - 1, 7, 3);
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), riffChunk('VP8X', header), ...image.map((chunk) => riffChunk(chunk.tag, chunk.body))]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'latin1');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

export function splitAnimatedWebp(data: Buffer): WebpAnimation {
  const all = webpChunks(data);
  const header = all?.[0];
  if (!all || header?.tag !== 'VP8X' || header.body.length < 10 || !((header.body[0] ?? 0) & VP8X_ANIMATION)) {
    throw new UnsupportedWebpError('Not an animated WebP');
  }
  const width = uint24(header.body, 4) + 1;
  const height = uint24(header.body, 7) + 1;
  const frames: WebpFrame[] = [];
  let previousDisposed = true;
  for (const chunk of all) {
    if (chunk.tag !== 'ANMF') continue;
    if (chunk.body.length < 16) throw new UnsupportedWebpError('A WebP frame header is cut short');
    const x = uint24(chunk.body, 0) * 2;
    const y = uint24(chunk.body, 3) * 2;
    const frameWidth = uint24(chunk.body, 6) + 1;
    const frameHeight = uint24(chunk.body, 9) + 1;
    const duration = uint24(chunk.body, 12);
    const flags = chunk.body[15] ?? 0;
    if (x !== 0 || y !== 0 || frameWidth !== width || frameHeight !== height) {
      throw new UnsupportedWebpError(`WebP frame ${frames.length + 1} covers ${frameWidth}x${frameHeight} at ${x},${y} of a ${width}x${height} canvas`);
    }
    if (!(flags & ANMF_NO_BLEND) && !previousDisposed) {
      throw new UnsupportedWebpError(`WebP frame ${frames.length + 1} is blended over the frame before it`);
    }
    const image = chunks(chunk.body, 16, chunk.body.length).filter((part) => part.tag === 'ALPH' || part.tag === 'VP8 ' || part.tag === 'VP8L');
    if (!image.some((part) => part.tag === 'VP8 ' || part.tag === 'VP8L')) throw new UnsupportedWebpError(`WebP frame ${frames.length + 1} has no picture`);
    frames.push({ data: stillWebp(width, height, image), durationMs: duration <= SHORTEST_FRAME_MS ? DEFAULT_FRAME_MS : duration });
    if (frames.length > MAX_FRAMES) throw new UnsupportedWebpError(`The WebP has more than ${MAX_FRAMES} frames`);
    previousDisposed = (flags & ANMF_DISPOSE) !== 0;
  }
  if (frames.length === 0) throw new UnsupportedWebpError('The animated WebP has no frames');
  return { width, height, frames };
}

export function concatList(names: readonly string[], durationsMs: readonly number[]): string {
  const lines = names.flatMap((name, index) => [`file '${name}'`, `duration ${((durationsMs[index] ?? DEFAULT_FRAME_MS) / 1_000).toFixed(3)}`]);
  const last = names.at(-1);
  return `${[...lines, ...(last ? [`file '${last}'`] : [])].join('\n')}\n`;
}

export async function writeWebpFrames(data: Buffer, dir: string): Promise<{ concat: string; durationS: number }> {
  const { frames } = splitAnimatedWebp(data);
  const names = frames.map((_, index) => `${String(index + 1).padStart(3, '0')}.webp`);
  await Promise.all(frames.map((frame, index) => fs.writeFile(path.join(dir, names[index] ?? ''), frame.data)));
  const concat = path.join(dir, 'frames.txt');
  await fs.writeFile(concat, concatList(names, frames.map((frame) => frame.durationMs)));
  return { concat, durationS: frames.reduce((sum, frame) => sum + frame.durationMs, 0) / 1_000 };
}
