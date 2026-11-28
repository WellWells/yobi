import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/*
 * An animated WebP as the app's FFmpeg can read it. That FFmpeg (6.1) decodes a still WebP but not
 * an animated one — that came with FFmpeg 9 — so the animation is taken apart here: every frame of
 * the RIFF container is wrapped as a still WebP of its own, and an FFmpeg concat list gives each
 * frame its duration. No pixel is decoded or changed: a frame's bytes are copied as they are.
 *
 * Only an animation whose every frame stands on its own is taken: each covers the whole canvas and
 * is drawn on a clear one (not blended over the frame before, or blended over one that was
 * disposed of). That is how Kakao ships every emoticon; any other animation
 * needs the frames composited, and is refused rather than shown wrong.
 */

export interface WebpFrame {
  /** The frame as a still WebP file. */
  data: Buffer;
  durationMs: number;
}

export interface WebpAnimation {
  width: number;
  height: number;
  frames: WebpFrame[];
}

/** An animated WebP these frames cannot be taken from as they are. */
export class UnsupportedWebpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedWebpError';
  }
}

/** No emoticon comes near this; a file with more is not taken apart into thousands of files. */
const MAX_FRAMES = 1_000;
/* A frame shown for no time at all is shown as browsers show it. */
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

/** The chunks from `start` to `end`, each padded to an even length as RIFF requires. */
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

/** The RIFF container's chunks; null when the bytes are not a WebP file. */
function webpChunks(data: Buffer): Chunk[] | null {
  if (data.length < 20 || data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WEBP') return null;
  const end = Math.min(data.length, 8 + data.readUInt32LE(4));
  return chunks(data, 12, end);
}

/** Whether the bytes are an animated WebP (a VP8X header with the animation flag). */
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

/** A frame's image chunks (`ALPH` and `VP8 `, or `VP8L`) as a still WebP of the given size. */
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

/** The animation's frames, each a still WebP; throws `UnsupportedWebpError` for one that needs compositing. */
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

/**
 * The concat list FFmpeg reads the frames by: each frame and how long it shows. The last frame is
 * named twice, or the concat demuxer would not hold it for its duration.
 */
export function concatList(names: readonly string[], durationsMs: readonly number[]): string {
  const lines = names.flatMap((name, index) => [`file '${name}'`, `duration ${((durationsMs[index] ?? DEFAULT_FRAME_MS) / 1_000).toFixed(3)}`]);
  const last = names.at(-1);
  return `${[...lines, ...(last ? [`file '${last}'`] : [])].join('\n')}\n`;
}

/**
 * Takes the animated WebP `data` apart into `dir` (which must exist): `001.webp`… and `frames.txt`.
 * Returns the list's path and the animation's whole length in seconds.
 */
export async function writeWebpFrames(data: Buffer, dir: string): Promise<{ concat: string; durationS: number }> {
  const { frames } = splitAnimatedWebp(data);
  const names = frames.map((_, index) => `${String(index + 1).padStart(3, '0')}.webp`);
  await Promise.all(frames.map((frame, index) => fs.writeFile(path.join(dir, names[index] ?? ''), frame.data)));
  const concat = path.join(dir, 'frames.txt');
  await fs.writeFile(concat, concatList(names, frames.map((frame) => frame.durationMs)));
  return { concat, durationS: frames.reduce((sum, frame) => sum + frame.durationMs, 0) / 1_000 };
}
