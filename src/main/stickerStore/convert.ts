import * as fs from 'node:fs/promises';
import { nativeImage } from 'electron';
import { spawnTool, toolEnv } from '../youtubeDownload/processTree';
import { resolveYtdlTools } from '../youtubeDownload/toolState';

/*
 * A shop's sticker made into what Telegram takes: a still one as a PNG with its longer side at
 * exactly 512 px, an animated one (a LINE APNG, or a Kakao animated WebP taken apart into frames by
 * `webpFrames.ts`) as a VP9 WEBM with alpha — one side 512, at most 3 seconds, at most 30 FPS, at
 * most 256 KB, no sound. A custom emoji is the same at exactly 100 × 100, whatever the picture's
 * shape: fitted inside and centred on transparency.
 */

/** What a picture is made into: a sticker, or a custom emoji. */
export type StickerShape = 'sticker' | 'emoji';

export const STICKER_SIDE = 512;
export const EMOJI_SIDE = 100;
/** What Telegram takes for a still sticker. */
export const STATIC_MAX_BYTES = 512 * 1_024;
export const VIDEO_MAX_BYTES = 256 * 1_024;
export const VIDEO_MAX_SECONDS = 3;
/** The quality steps tried in turn while the result is over `VIDEO_MAX_BYTES`; the last is the worst worth sending. */
export const CRF_LADDER = [32, 38, 44, 50] as const;
/** One sticker converts in about half a second; this only stops a stuck FFmpeg. */
const CONVERT_TIMEOUT_MS = 120_000;

/** The size with the longer side at exactly `side` px and the other in proportion, never under 1. */
export function fitToSide(width: number, height: number, side: number = STICKER_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new Error(`Not a picture size: ${width}x${height}`);
  const scale = side / Math.max(width, height);
  const other = Math.max(1, Math.round(Math.min(width, height) * scale));
  return width >= height ? { width: side, height: other } : { width: other, height: side };
}

/** A `width` × `height` BGRA bitmap centred on a transparent `side` × `side` one. */
export function centredOn(bitmap: Buffer, width: number, height: number, side: number): Buffer {
  if (bitmap.length !== width * height * 4 || width > side || height > side) throw new Error(`A ${width}x${height} bitmap does not fit ${side}x${side}`);
  const out = Buffer.alloc(side * side * 4);
  const left = Math.floor((side - width) / 2);
  const top = Math.floor((side - height) / 2);
  for (let row = 0; row < height; row++) bitmap.copy(out, ((top + row) * side + left) * 4, row * width * 4, (row + 1) * width * 4);
  return out;
}

/**
 * A still picture as Telegram takes it: a PNG, transparency kept — a sticker with its longer side
 * at 512 px, a custom emoji at exactly 100 × 100.
 */
export function staticStickerPng(data: Buffer, shape: StickerShape = 'sticker'): Buffer {
  const image = nativeImage.createFromBuffer(data);
  const size = image.getSize();
  if (image.isEmpty() || !size.width || !size.height) throw new Error('A sticker picture could not be read');
  const side = shape === 'emoji' ? EMOJI_SIDE : STICKER_SIDE;
  const scaled = image.resize({ ...fitToSide(size.width, size.height, side), quality: 'best' });
  const fitted = scaled.getSize();
  if (shape === 'sticker' || (fitted.width === side && fitted.height === side)) return scaled.toPNG();
  return nativeImage.createFromBitmap(centredOn(scaled.toBitmap(), fitted.width, fitted.height, side), { width: side, height: side }).toPNG();
}

const SCALE_FILTER = `scale='if(gte(iw,ih),${STICKER_SIDE},-2)':'if(gte(iw,ih),-2,${STICKER_SIDE})':flags=lanczos,fps=30`;
/* `pad` needs a size that fits: the scale first fits the picture inside, the pad centres it on transparency. */
const EMOJI_FILTER = `scale=${EMOJI_SIDE}:${EMOJI_SIDE}:force_original_aspect_ratio=decrease:flags=lanczos,`
  + `pad=${EMOJI_SIDE}:${EMOJI_SIDE}:(ow-iw)/2:(oh-ih)/2:color=black@0,fps=30`;

/**
 * What FFmpeg reads an animation from: a file it decodes itself (an APNG), or a concat list of
 * still frames, each with its duration, whose whole length is already known (an animated WebP,
 * which the app's FFmpeg cannot decode: see `webpFrames.ts`).
 */
export type VideoSource = string | { concat: string; durationS: number };

function inputArgs(source: VideoSource): string[] {
  return typeof source === 'string' ? ['-i', source] : ['-f', 'concat', '-i', source.concat];
}

/**
 * The FFmpeg arguments for one video sticker. An animation longer than 3 seconds is sped up to
 * fit rather than cut (`durationS` is its measured length, null when unknown); `-t` is only the
 * backstop for a length that could not be measured. Every value is its own argument: no shell.
 */
export function videoArgs(input: VideoSource, output: string, crf: number, durationS: number | null, shape: StickerShape = 'sticker'): string[] {
  if (!Number.isInteger(crf) || crf < 0 || crf > 63) throw new Error(`invalid crf ${crf}`);
  const speedUp = durationS !== null && durationS > VIDEO_MAX_SECONDS ? `setpts=PTS*${(VIDEO_MAX_SECONDS / durationS).toFixed(6)},` : '';
  return [
    '-v', 'error', '-y', ...inputArgs(input), '-vf', `${speedUp}${shape === 'emoji' ? EMOJI_FILTER : SCALE_FILTER}`,
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', String(crf), '-row-mt', '1', '-an',
    '-t', String(VIDEO_MAX_SECONDS), output,
  ];
}

/**
 * An animation's length from ffprobe's `pts_time,duration_time` packet lines: where its last
 * frame starts plus how long that frame is shown. Null when no packet carries a time.
 */
export function packetsDuration(csv: string): number | null {
  let end: number | null = null;
  for (const line of csv.split(/\r?\n/)) {
    const [startText, lengthText] = line.split(',');
    const start = Number(startText);
    if (!startText?.trim() || !Number.isFinite(start)) continue;
    const length = Number(lengthText);
    const frameEnd = start + (Number.isFinite(length) && length > 0 ? length : 0);
    if (end === null || frameEnd > end) end = frameEnd;
  }
  return end;
}

/** What `videoSticker` needs of the outside: FFmpeg, the animation's length, the result's size. */
export interface VideoTools {
  /** Runs FFmpeg with these arguments; rejects when it fails, with an AbortError on Stop. */
  run(args: readonly string[], signal?: AbortSignal): Promise<void>;
  /** The animation's length in seconds, null when it cannot be told. */
  duration(file: string, signal?: AbortSignal): Promise<number | null>;
  size(file: string): Promise<number>;
  remove(file: string): Promise<void>;
}

/**
 * Writes `output`, the video sticker of the animation `input`, at the best step of `CRF_LADDER`
 * that fits Telegram's size limit. False when even the last step is over it: nothing is left
 * behind, and the caller leaves that sticker out. A Stop is rethrown, the half-written file removed.
 */
export async function videoSticker(
  input: VideoSource, output: string, tools: VideoTools, signal?: AbortSignal, shape: StickerShape = 'sticker',
): Promise<boolean> {
  signal?.throwIfAborted();
  try {
    const durationS = typeof input === 'string' ? await tools.duration(input, signal) : input.durationS;
    for (const crf of CRF_LADDER) {
      signal?.throwIfAborted();
      await tools.run(videoArgs(input, output, crf, durationS, shape), signal);
      const bytes = await tools.size(output);
      if (bytes <= 0) throw new Error('FFmpeg wrote nothing for a sticker');
      if (bytes <= VIDEO_MAX_BYTES) return true;
    }
  } catch (err) {
    await tools.remove(output).catch(() => {});
    throw err;
  }
  await tools.remove(output).catch(() => {});
  return false;
}

function stopped(): Error {
  const err = new Error('Converting stickers stopped');
  err.name = 'AbortError';
  return err;
}

/** The last non-empty line a tool printed, for a log line. */
function lastLine(text: string): string {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? '';
}

/** The app's own FFmpeg and ffprobe; null when the download tools are not installed. */
export async function managedVideoTools(): Promise<VideoTools | null> {
  const tools = await resolveYtdlTools();
  if (!tools) return null;
  return {
    run: async (args, signal) => {
      const result = await spawnTool(tools.ffmpeg, args, { env: toolEnv(), signal, timeoutMs: CONVERT_TIMEOUT_MS, maxOutputBytes: 64_000 });
      if (result.aborted || signal?.aborted) throw stopped();
      if (result.timedOut) throw new Error('FFmpeg took too long on a sticker');
      if (result.code !== 0) throw new Error(`FFmpeg could not convert a sticker: ${lastLine(result.stderr) || `exit ${result.code}`}`);
    },
    duration: async (file, signal) => {
      const result = await spawnTool(tools.ffprobe, [
        '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', file,
      ], { env: toolEnv(), signal, timeoutMs: CONVERT_TIMEOUT_MS, maxOutputBytes: 1_000_000 });
      if (result.aborted || signal?.aborted) throw stopped();
      return result.code === 0 ? packetsDuration(result.stdout) : null;
    },
    size: async (file) => fs.stat(file).then((stat) => stat.size, () => 0),
    remove: (file) => fs.rm(file, { force: true }),
  };
}
