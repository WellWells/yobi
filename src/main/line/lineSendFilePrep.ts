import { stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { LineError } from './errors';
import { jpegGPSRangesOf } from './lineExifGps';
import { hashFile } from './lineMediaFiles';
import { goQuote } from './lineGoText';
import { codecName, readMP4, type Mp4Info } from './lineMp4';
import { makePhoto, makeVideo, photoExt, videoExt, type ImageCodec } from './linePhoto';
import { CONTENT_AUDIO, CONTENT_FILE, CONTENT_IMAGE, CONTENT_VIDEO } from './lineSendText';

export const MAX_SEND_FILE_BYTES = 1 << 30;
export const MAX_SEND_FILES = 50;
const MAX_PHOTO_BYTES = 20 << 20;
const MAX_VIDEO_BYTES = 200 << 20;

export interface FileSend {
  path: string;
  name: string;
  kind: 'file' | 'image' | 'video' | 'audio';
  bytes: number;
  sha256: string;
  duration_ms?: number;
  gps_removed?: boolean;
  width?: number;
  height?: number;
  status: string;
  verified?: boolean;
  server_message_id?: string;
  sent_at?: string;
  expires_at?: string;
  error?: string;
}

export interface PreparedFile {
  file: FileSend;
  contentType: number;
  ext: string;
  preview: Buffer | null;
  animated?: boolean;
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export function humanBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(1)} GB`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
  if (n >= 1 << 10) return `${(n / (1 << 10)).toFixed(1)} KB`;
  return `${n} bytes`;
}

function bad(message: string): LineError {
  return new LineError('INVALID_ARGUMENT', message);
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function extOf(name: string): string {
  return (/\.([^.\\/]*)$/.exec(name)?.[1] ?? '').toLowerCase();
}

async function checkFile(path: string): Promise<PreparedFile> {
  if (path === '') throw bad('file needs a path');
  const abs = resolve(path);
  let size: number;
  try {
    const st = await stat(abs);
    if (!st.isFile()) throw bad(`${goQuote(path)} is not a regular file`);
    size = st.size;
  } catch (err) {
    if (err instanceof LineError) throw err;
    throw bad(`cannot read file ${goQuote(path)}: ${errText(err)}`);
  }
  const name = basename(abs);
  if (size === 0) throw bad(`${goQuote(path)} is empty; LINE does not send empty files`);
  if (size > MAX_SEND_FILE_BYTES) throw bad(`${goQuote(path)} is ${humanBytes(size)}; LINE's limit is 1 GB per file`);
  if (LONE_SURROGATE.test(name)) throw bad(`the file name of ${goQuote(path)} is not valid UTF-8`);
  let hashed: { sha256: string; bytes: number };
  let hasGps: boolean;
  try {
    hashed = await hashFile(abs);
    hasGps = (await jpegGPSRangesOf(abs)).length > 0;
  } catch (err) {
    throw bad(`cannot read file ${goQuote(path)}: ${errText(err)}`);
  }
  if (hashed.bytes !== size) throw bad(`${goQuote(path)} changed while it was being read; try again`);
  return {
    file: { path: abs, name, kind: 'file', bytes: size, sha256: hashed.sha256, ...(hasGps ? { gps_removed: true } : {}), status: '' },
    contentType: CONTENT_FILE,
    ext: '',
    preview: null,
  };
}

export async function prepareFile(path: string, asFile: boolean, codec: ImageCodec, notify: (note: string) => void): Promise<PreparedFile> {
  const j = await checkFile(path);
  const { path: abs, name, bytes: size } = j.file;
  const ext = extOf(name);
  if (asFile) return j;
  if (videoExt(ext)) {
    if (size > MAX_VIDEO_BYTES) {
      notify(`note: ${name} is larger than ${humanBytes(MAX_VIDEO_BYTES)}, so it goes as a file, not a video, as LINE does`);
      return j;
    }
    try {
      const v = await makeVideo(abs, codec);
      return { ...j, file: { ...j.file, kind: 'video', duration_ms: v.durationMs }, contentType: CONTENT_VIDEO, ext, preview: v.preview };
    } catch (err) {
      notify(`note: ${name} goes as a file, not a video: ${errText(err)}`);
      return j;
    }
  }
  if (!photoExt(ext) && ext !== 'gif') return j;
  if (size > MAX_PHOTO_BYTES) {
    notify(`note: ${name} is larger than ${humanBytes(MAX_PHOTO_BYTES)}, so it goes as a file, not a photo, as LINE does`);
    return j;
  }
  try {
    const img = await makePhoto(abs, ext, codec);
    return {
      ...j,
      file: { ...j.file, kind: 'image', width: img.width, height: img.height },
      contentType: CONTENT_IMAGE,
      ext,
      preview: img.preview,
      ...(img.animated ? { animated: true } : {}),
    };
  } catch (err) {
    notify(`note: ${name} goes as a file, not a photo: ${errText(err)}`);
    return j;
  }
}

export async function prepareVoice(path: string): Promise<PreparedFile> {
  const j = await checkFile(path);
  const refuse = (why: string): LineError => bad(`${goQuote(path)} cannot go as a voice message: ${why}; LINE's apps record a voice message as AAC sound in an MP4 (.m4a) file`);
  let info: Mp4Info;
  try {
    info = await readMP4(j.file.path);
  } catch (err) {
    throw refuse(errText(err));
  }
  if (info.video !== '') throw refuse('it has video');
  if (info.audio === '') throw refuse('it has no sound');
  if (info.audio !== 'mp4a') throw refuse(`its sound is ${codecName(info.audio)}, not AAC`);
  return { ...j, file: { ...j.file, kind: 'audio', duration_ms: info.durationMs }, contentType: CONTENT_AUDIO, ext: extOf(j.file.name) };
}

async function prepareAll(paths: readonly string[], allowDuplicate: boolean, prepare: (path: string) => Promise<PreparedFile>): Promise<PreparedFile[]> {
  if (paths.length === 0) throw bad('no files to send');
  if (paths.length > MAX_SEND_FILES) throw bad(`too many files: ${paths.length} (limit ${MAX_SEND_FILES} per send); split them into several sends`);
  const seen = new Map<string, string>();
  const jobs: PreparedFile[] = [];
  for (const p of paths) {
    const j = await prepare(p);
    const prev = seen.get(j.file.sha256);
    if (prev !== undefined && !allowDuplicate) {
      throw bad(`the same file is given twice (${prev} and ${p}); add allow_duplicate only if you mean to send it twice`);
    }
    seen.set(j.file.sha256, p);
    jobs.push(j);
  }
  return jobs;
}

export function prepareFiles(paths: readonly string[], asFile: boolean, allowDuplicate: boolean, codec: ImageCodec, notify: (note: string) => void = () => undefined): Promise<PreparedFile[]> {
  return prepareAll(paths, allowDuplicate, (p) => prepareFile(p, asFile, codec, notify));
}

export function prepareVoiceFiles(paths: readonly string[], allowDuplicate: boolean): Promise<PreparedFile[]> {
  return prepareAll(paths, allowDuplicate, prepareVoice);
}
