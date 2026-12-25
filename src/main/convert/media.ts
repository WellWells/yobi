import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnTool, toolEnv } from '../managedTools/processTree';
import { resolveYtdlTools } from '../youtubeDownload/toolState';
import { AudioExtractError, extractMp3 } from '../downloader/extractAudio';
import { ffmpegInput, listsOtherFiles } from '../downloader/ffmpegInput';
import { writeFileAtomic } from '../atomicWrite';
import { sendLog } from '../helpers';

export class MediaConvertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MediaConvertError';
  }
}

export const CONVERT_MP3_KBPS = 128;
const PROBE_TIMEOUT_MS = 60_000;
const SUBTITLE_TIMEOUT_MS = 5 * 60_000;

export const MEDIA_EXTENSIONS: ReadonlySet<string> = new Set([
  '.mp4', '.m4v', '.mov', '.mkv', '.webm', '.avi', '.wmv', '.flv', '.ts', '.mts', '.m2ts', '.3gp', '.mpg', '.mpeg',
  '.mp3', '.m4a', '.aac', '.wav', '.flac', '.ogg', '.oga', '.opus', '.wma', '.amr',
]);

const FFMPEG_MISSING = 'FFmpeg is not installed, so videos and recordings cannot be converted here. Tell the user to install it in Settings (the download tools), then ask again.';

export interface MediaDeps {
  spawn: typeof spawnTool;
  ffmpeg: () => Promise<string | null>;
  extractMp3: typeof extractMp3;
}

const defaultDeps: MediaDeps = {
  spawn: spawnTool,
  ffmpeg: async () => (await resolveYtdlTools())?.ffmpeg ?? null,
  extractMp3,
};

export async function mediaToMp3(file: string, output: string, signal?: AbortSignal, deps: MediaDeps = defaultDeps): Promise<void> {
  if (!(await deps.ffmpeg())) throw new MediaConvertError(FFMPEG_MISSING);
  try {
    await deps.extractMp3(file, output, CONVERT_MP3_KBPS, { title: path.parse(file).name, artist: '' }, signal);
  } catch (err) {
    if (err instanceof AudioExtractError) {
      throw new MediaConvertError(`No MP3 could be made from "${path.basename(file)}" (it may have no sound, or not be a video or recording). Tell the user.`);
    }
    throw err;
  }
}

export interface SubtitleTrack {
  index: number;
  language: string;
  codec: string;
  title: string;
}

const TEXT_CODECS: ReadonlySet<string> = new Set(['subrip', 'srt', 'ass', 'ssa', 'mov_text', 'webvtt', 'text', 'microdvd', 'subviewer', 'subviewer1', 'mpl2', 'jacosub', 'realtext', 'sami', 'stl', 'vplayer', 'pjs']);

export function subtitleTracksOf(stderr: string): SubtitleTrack[] {
  const tracks: SubtitleTrack[] = [];
  const lines = stderr.split(/\r?\n/);
  lines.forEach((line, at) => {
    const found = /Stream #\d+:\d+(?:\[[^\]]*\])?(?:\(([A-Za-z-]+)\))?[^:]*: Subtitle: ([\w-]+)/.exec(line);
    if (!found) return;
    let title = '';
    for (let next = at + 1; next < lines.length && !/Stream #/.test(lines[next]); next++) {
      const named = /^\s+title\s*:\s*(.+)$/.exec(lines[next]);
      if (named) {
        title = named[1].trim();
        break;
      }
    }
    tracks.push({ index: tracks.length, language: (found[1] ?? '').toLowerCase(), codec: found[2].toLowerCase(), title });
  });
  return tracks;
}

const LANGUAGE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  en: ['eng', 'en', 'english'],
  zh: ['chi', 'zho', 'zh', 'chinese', 'cht', 'chs', 'zh-tw', 'zh-hant', 'zh-cn', 'zh-hans'],
  ja: ['jpn', 'ja', 'japanese'],
  ko: ['kor', 'ko', 'korean'],
  fr: ['fre', 'fra', 'fr', 'french'],
  de: ['ger', 'deu', 'de', 'german'],
  es: ['spa', 'es', 'spanish'],
};

function languageKey(text: string): string {
  const lower = text.trim().toLowerCase();
  return Object.entries(LANGUAGE_ALIASES).find(([, names]) => names.includes(lower))?.[0] ?? lower;
}

export function pickSubtitleTrack(tracks: readonly SubtitleTrack[], asked: string): SubtitleTrack | string {
  const listed = tracks.map((t) => `${t.index + 1}${t.language ? ` (${t.language})` : ''}${t.title ? ` "${t.title}"` : ''}${TEXT_CODECS.has(t.codec) ? '' : ' [picture subtitles]'}`).join(', ');
  if (tracks.length === 0) return 'This video has no subtitle track of its own. If it was saved from a link, get that link\'s own timed subtitles instead; otherwise tell the user. Never write subtitles yourself and call them the video\'s.';
  const wanted = asked.trim();
  let track: SubtitleTrack | undefined;
  if (!wanted) track = tracks.find((t) => TEXT_CODECS.has(t.codec)) ?? tracks[0];
  else if (/^\d+$/.test(wanted)) track = tracks[Number(wanted) - 1];
  else track = tracks.find((t) => t.language && languageKey(t.language) === languageKey(wanted));
  if (!track) return `No subtitle track matches "${wanted}". The video's tracks: ${listed}. Set "track" to one of them.`;
  if (!TEXT_CODECS.has(track.codec)) {
    return `Track ${track.index + 1} holds subtitles as pictures (${track.codec}), which cannot be turned into text here. The video's tracks: ${listed}.`;
  }
  return track;
}

export function srtForPlayers(text: string): string {
  return `﻿${text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim().replace(/\n/g, '\r\n')}\r\n`;
}

export async function extractSubtitles(file: string, output: string, asked: string, signal?: AbortSignal, deps: MediaDeps = defaultDeps): Promise<SubtitleTrack> {
  const ffmpeg = await deps.ffmpeg();
  if (!ffmpeg) throw new MediaConvertError(FFMPEG_MISSING);
  const probe = await deps.spawn(ffmpeg, ['-hide_banner', ...ffmpegInput(file)], { env: toolEnv(), signal, timeoutMs: PROBE_TIMEOUT_MS });
  if (probe.aborted || signal?.aborted) throw abortError();
  const picked = pickSubtitleTrack(subtitleTracksOf(probe.stderr), asked);
  if (typeof picked === 'string') throw new MediaConvertError(picked);
  const raw = `${output}.raw.srt`;
  try {
    const result = await deps.spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...ffmpegInput(file), '-map', `0:s:${picked.index}`, '-c:s', 'srt', raw], {
      env: toolEnv(), signal, timeoutMs: SUBTITLE_TIMEOUT_MS,
    });
    if (result.aborted || signal?.aborted) throw abortError();
    const text = result.code === 0 ? await fs.readFile(raw, 'utf8').catch(() => '') : '';
    if (!text.trim()) throw new MediaConvertError(`Subtitle track ${picked.index + 1} could not be taken out of "${path.basename(file)}". Tell the user.`);
    await writeFileAtomic(output, srtForPlayers(text));
    return picked;
  } finally {
    await fs.rm(raw, { force: true }).catch(() => undefined);
  }
}

export const SUBTITLE_FILE_EXTENSIONS: ReadonlySet<string> = new Set(['.srt', '.vtt', '.ass', '.ssa']);

export type SubtitledContainer = 'mp4' | 'mkv';

export interface MuxOptions {
  container: SubtitledContainer;
  burn: boolean;
  timeLimitMs?: number;
}

const MUX_TIMEOUT_MS = 15 * 60_000;
const BURN_TIMEOUT_MS = 90 * 60_000;

const ISO_639_2: Readonly<Record<string, string>> = { zh: 'chi', en: 'eng', ja: 'jpn', ko: 'kor', fr: 'fre', de: 'ger', es: 'spa' };

export function subtitleLanguageTag(file: string): string {
  const parts = path.parse(file).name.split('.');
  if (parts.length < 2) return '';
  return ISO_639_2[languageKey(parts.at(-1) ?? '')] ?? '';
}

export function muxSubtitleArgs(video: string, subtitle: string, output: string, options: MuxOptions, burnSource = ''): string[] {
  const head = ['-hide_banner', '-loglevel', 'error', '-y', ...ffmpegInput(video)];
  if (options.burn) {
    return [
      ...head, '-map', '0:v:0', '-map', '0:a?', '-vf', `subtitles=${burnSource}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'copy',
      ...(options.container === 'mp4' ? ['-movflags', '+faststart'] : []), output,
    ];
  }
  const language = subtitleLanguageTag(subtitle);
  return [
    ...head, ...ffmpegInput(subtitle), '-map', '0:v', '-map', '0:a?', '-map', '1:0', '-c', 'copy',
    '-c:s', options.container === 'mp4' ? 'mov_text' : 'srt',
    ...(language ? ['-metadata:s:s:0', `language=${language}`] : []),
    '-disposition:s:0', 'default',
    ...(options.container === 'mp4' ? ['-movflags', '+faststart'] : []), output,
  ];
}

export async function muxSubtitles(video: string, subtitle: string, output: string, options: MuxOptions, signal?: AbortSignal, deps: MediaDeps = defaultDeps): Promise<void> {
  const ffmpeg = await deps.ffmpeg();
  if (!ffmpeg) throw new MediaConvertError(FFMPEG_MISSING);
  const scratch = options.burn ? await fs.mkdtemp(path.join(os.tmpdir(), 'yobi-burn-')) : '';
  try {
    const burnSource = options.burn ? `subs-${randomUUID().slice(0, 8)}${path.extname(subtitle).toLowerCase()}` : '';
    if (burnSource) {
      await fs.copyFile(subtitle, path.join(scratch, burnSource));
      if (listsOtherFiles(await fs.readFile(path.join(scratch, burnSource), 'latin1'))) {
        throw new MediaConvertError(`"${path.basename(subtitle)}" is not a subtitle file. Tell the user.`);
      }
    }
    const result = await deps.spawn(ffmpeg, muxSubtitleArgs(video, subtitle, output, options, burnSource), {
      env: toolEnv(), signal, timeoutMs: Math.min(options.burn ? BURN_TIMEOUT_MS : MUX_TIMEOUT_MS, options.timeLimitMs ?? Infinity), ...(scratch ? { cwd: scratch } : {}),
    });
    if (result.aborted || signal?.aborted) throw abortError();
    const size = result.code === 0 ? (await fs.stat(output).catch(() => null))?.size ?? 0 : 0;
    if (size === 0) {
      const how = options.burn ? 'drawn into' : 'added to';
      sendLog(`⚠️ [export] subtitles not ${how} the video: ${result.stderr.trim().split(/\r?\n/)[0] || `FFmpeg exit ${result.code}`}`);
      throw new MediaConvertError(`The subtitles could not be ${how} "${path.basename(video)}"${result.timedOut ? ' in time' : ''} (the video or the subtitle file may not be one FFmpeg reads). Tell the user.`);
    }
  } finally {
    if (scratch) await fs.rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}

function abortError(): Error {
  const err = new Error('Converting stopped');
  err.name = 'AbortError';
  return err;
}
