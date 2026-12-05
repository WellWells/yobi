import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { nativeImage } from 'electron';
import { writeFileAtomic } from '../atomicWrite';
import { chatMediaDir, pruneChatMedia } from '../chatMedia';
import type { FoundMap } from './metroMaps';

export const MAP_PICTURE_LONG_SIDE = 4_000;
const JPEG_QUALITY = 85;

const shrunk = new Map<string, Buffer>();

function versionKey(map: FoundMap): string {
  return `${map.image}|${map.updated ?? ''}|${map.bytes.length}`;
}

export function shrinkMap(map: FoundMap): Buffer {
  const key = versionKey(map);
  const held = shrunk.get(key);
  if (held) return held;
  const image = nativeImage.createFromBuffer(Buffer.from(map.bytes));
  if (image.isEmpty()) throw new Error('the map image could not be decoded');
  const { width, height } = image.getSize();
  const fitted = Math.max(width, height) <= MAP_PICTURE_LONG_SIDE ? image
    : image.resize(width >= height ? { width: MAP_PICTURE_LONG_SIDE, quality: 'good' } : { height: MAP_PICTURE_LONG_SIDE, quality: 'good' });
  const jpeg = fitted.toJPEG(JPEG_QUALITY);
  for (const old of shrunk.keys()) if (old.startsWith(`${map.image}|`)) shrunk.delete(old);
  shrunk.set(key, jpeg);
  return jpeg;
}

function stamp(now: Date): string {
  return now.toISOString().replace(/[-:]/gu, '').replace('T', '-').slice(0, 15);
}

export async function saveMapPicture(map: FoundMap): Promise<string> {
  const jpeg = shrinkMap(map);
  const dir = chatMediaDir();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `metro-map-${map.system}-${stamp(new Date())}-${Math.random().toString(36).slice(2, 8)}.jpg`);
  await writeFileAtomic(file, jpeg);
  void pruneChatMedia().catch(() => {});
  return file;
}
