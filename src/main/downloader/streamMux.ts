import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { spawnTool, toolEnv } from '../youtubeDownload/processTree';
import { resolveYtdlTools } from '../youtubeDownload/toolState';
import { ffmpegInput } from './ffmpegInput';

export interface StreamMuxDeps {
  spawn: typeof spawnTool;
  ffmpeg: () => Promise<string | null>;
}

export const defaultMuxDeps: StreamMuxDeps = {
  spawn: spawnTool,
  ffmpeg: async () => (await resolveYtdlTools())?.ffmpeg ?? null,
};

const MUX_TIMEOUT_MS = 30 * 60_000;

export type MuxTarget = 'mp4' | 'm4a';

export function muxArgs(target: MuxTarget, inputs: { video?: string; audio?: string }, output: string): string[] {
  const head = ['-hide_banner', '-loglevel', 'error', '-y'];
  const tail = ['-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', output];
  if (target === 'm4a') {
    if (!inputs.audio) throw new Error('an M4A needs an audio stream');
    return [...head, ...ffmpegInput(inputs.audio), '-map', '0:a:0', ...tail];
  }
  if (!inputs.video) throw new Error('an MP4 needs a video stream');
  if (inputs.audio) return [...head, ...ffmpegInput(inputs.video), ...ffmpegInput(inputs.audio), '-map', '0:v:0', '-map', '1:a:0', ...tail];
  return [...head, ...ffmpegInput(inputs.video), '-map', '0:v:0', '-map', '0:a:0?', ...tail];
}

export class MuxError extends Error {
  constructor(message: string, readonly toolsMissing = false) {
    super(message);
    this.name = 'MuxError';
  }
}

function lastLine(text: string): string {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).at(-1) ?? '';
}

function stopped(): Error {
  const err = new Error('Putting the video together stopped');
  err.name = 'AbortError';
  return err;
}

export async function muxStreams(
  target: MuxTarget,
  inputs: { video?: string; audio?: string },
  output: string,
  signal?: AbortSignal,
  deps: StreamMuxDeps = defaultMuxDeps,
): Promise<void> {
  const ffmpeg = await deps.ffmpeg();
  if (!ffmpeg) throw new MuxError('FFmpeg is not installed', true);
  const temp = path.join(path.dirname(output), `.${path.basename(output)}.${randomUUID()}.part`);
  try {
    const result = await deps.spawn(ffmpeg, muxArgs(target, inputs, temp), { env: toolEnv(), signal, timeoutMs: MUX_TIMEOUT_MS });
    if (result.aborted || signal?.aborted) throw stopped();
    const stat = await fs.stat(temp).catch(() => null);
    if (result.code !== 0 || !stat?.isFile() || stat.size <= 0) {
      throw new MuxError(result.timedOut ? 'FFmpeg timed out' : lastLine(result.stderr) || `FFmpeg exited with ${String(result.code)}`);
    }
    await fs.rename(temp, output);
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {});
  }
}
