import * as fs from 'node:fs/promises';
import { spawnTool, toolEnv } from '../youtubeDownload/processTree';
import { resolveYtdlTools } from '../youtubeDownload/toolState';
import { ffmpegInput } from './ffmpegInput';

export interface Mp3Tags {
  title: string;
  artist: string;
  cover?: string;
}

export interface ExtractAudioDeps {
  spawn: typeof spawnTool;
  ffmpeg: () => Promise<string | null>;
}

const defaultDeps: ExtractAudioDeps = {
  spawn: spawnTool,
  ffmpeg: async () => (await resolveYtdlTools())?.ffmpeg ?? null,
};

const EXTRACT_TIMEOUT_MS = 10 * 60_000;
const TAG_MAX_CHARS = 120;

export function tagText(text: string): string {
  const line = text.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(line);
  return chars.length > TAG_MAX_CHARS ? `${chars.slice(0, TAG_MAX_CHARS - 1).join('')}…` : line;
}

export function mp3ExtractArgs(input: string, output: string, bitrateKbps: number, tags: Mp3Tags): string[] {
  if (!Number.isInteger(bitrateKbps) || bitrateKbps < 32 || bitrateKbps > 320) throw new Error(`invalid MP3 bitrate ${bitrateKbps}`);
  const cover = tags.cover
    ? ['-map', '1:v:0', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)']
    : [];
  const title = tagText(tags.title);
  const artist = tagText(tags.artist);
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    ...ffmpegInput(input),
    ...(tags.cover ? ffmpegInput(tags.cover) : []),
    '-map', '0:a:0',
    ...cover,
    '-c:a', 'libmp3lame', '-b:a', `${bitrateKbps}k`,
    '-map_metadata', '-1',
    '-id3v2_version', '3',
    ...(title ? ['-metadata', `title=${title}`] : []),
    ...(artist ? ['-metadata', `artist=${artist}`] : []),
    output,
  ];
}

export class AudioExtractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AudioExtractError';
  }
}

function lastLine(text: string): string {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? '';
}

async function nonEmpty(file: string): Promise<boolean> {
  return fs.stat(file).then((stat) => stat.isFile() && stat.size > 0, () => false);
}

function stopped(): Error {
  const err = new Error('Converting to MP3 stopped');
  err.name = 'AbortError';
  return err;
}

export async function extractMp3(
  input: string,
  output: string,
  bitrateKbps: number,
  tags: Mp3Tags,
  signal?: AbortSignal,
  deps: ExtractAudioDeps = defaultDeps,
): Promise<void> {
  const ffmpeg = await deps.ffmpeg();
  if (!ffmpeg) throw new AudioExtractError('FFmpeg is not installed');
  const attempts: Mp3Tags[] = tags.cover ? [tags, { title: tags.title, artist: tags.artist }] : [tags];
  let reason = '';
  for (const attempt of attempts) {
    const result = await deps.spawn(ffmpeg, mp3ExtractArgs(input, output, bitrateKbps, attempt), {
      env: toolEnv(),
      signal,
      timeoutMs: EXTRACT_TIMEOUT_MS,
    });
    if (result.aborted || signal?.aborted) {
      await fs.rm(output, { force: true }).catch(() => {});
      throw stopped();
    }
    if (result.code === 0 && (await nonEmpty(output))) return;
    await fs.rm(output, { force: true }).catch(() => {});
    reason = result.timedOut ? 'FFmpeg timed out' : lastLine(result.stderr) || `FFmpeg exited with ${String(result.code)}`;
  }
  throw new AudioExtractError(reason);
}
