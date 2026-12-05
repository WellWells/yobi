import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { sendLog } from '../helpers';
import { defaultMuxDeps, muxStreams } from './streamMux';
import type { StreamMuxDeps } from './streamMux';

const MAX_TOP_BOXES = 64;
const BOX_HEADER_BYTES = 16;

export type Mp4Layout = 'faststart' | 'moov-at-end' | 'other';

export async function mp4Layout(file: string): Promise<Mp4Layout> {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const header = Buffer.alloc(BOX_HEADER_BYTES);
    let pos = 0;
    let sawMdat = false;
    for (let index = 0; index < MAX_TOP_BOXES && pos + 8 <= size; index++) {
      const { bytesRead } = await handle.read(header, 0, BOX_HEADER_BYTES, pos);
      const type = header.toString('latin1', 4, 8);
      if (index === 0 && type !== 'ftyp') return 'other';
      if (type === 'moov') return sawMdat ? 'moov-at-end' : 'faststart';
      if (type === 'moof') return 'other';
      if (type === 'mdat') sawMdat = true;
      let length = header.readUInt32BE(0);
      if (length === 1) {
        if (bytesRead < BOX_HEADER_BYTES) return 'other';
        length = Number(header.readBigUInt64BE(8));
      } else if (length === 0) {
        return 'other';
      }
      if (length < 8) return 'other';
      pos += length;
    }
    return 'other';
  } finally {
    await handle.close();
  }
}

export async function ensureFaststart(
  file: string,
  signal?: AbortSignal,
  deps: StreamMuxDeps = defaultMuxDeps,
  log: (line: string) => void = sendLog,
): Promise<boolean> {
  const layout = await mp4Layout(file).catch((): Mp4Layout => 'other');
  if (layout !== 'moov-at-end') return false;
  try {
    await muxStreams('mp4', { video: file }, file, signal, deps);
    log(`⏩ [Media] moved the MP4 index to the front: ${path.basename(file)}`);
    return true;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    log(`⚠️ [Media] kept ${path.basename(file)} as downloaded; moving its index failed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
