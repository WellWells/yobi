import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { nativeImage } from 'electron';
import type { MarkdownCaptureRequest } from '../shared/types';
import { PLACE_PHOTOS_PRINTED } from '../shared/widgets/place';
import { chatMediaDir } from './chatMedia';
import { sniffImageFormat } from './imageSize';

const WIDTH = 900;
const JPEG_QUALITY = 84;
const RAW_MAX_BYTES = 3_000_000;

async function asData(file: string): Promise<string | null> {
  const bytes = await fs.readFile(file).catch(() => null);
  if (!bytes) return null;
  const image = nativeImage.createFromBuffer(bytes);
  if (!image.isEmpty()) {
    const small = image.getSize().width > WIDTH ? image.resize({ width: WIDTH, quality: 'good' }) : image;
    return `data:image/jpeg;base64,${small.toJPEG(JPEG_QUALITY).toString('base64')}`;
  }
  const format = sniffImageFormat(bytes);
  return format && bytes.length <= RAW_MAX_BYTES ? `data:image/${format};base64,${bytes.toString('base64')}` : null;
}

export async function capturePictures({ payload }: MarkdownCaptureRequest, folder = chatMediaDir()): Promise<Record<string, string>> {
  const pictures: Record<string, string> = {};
  for (const item of (payload.turns ?? []).flatMap((turn) => turn.charts ?? [])) {
    if (!('widget' in item) || item.widget.k !== 'place') continue;
    let shown = 0;
    for (const file of item.widget.photos) {
      if (shown === PLACE_PHOTOS_PRINTED) break;
      if (path.dirname(path.resolve(file)) !== path.resolve(folder)) continue;
      const data = pictures[file] ?? await asData(file);
      if (!data) continue;
      pictures[file] = data;
      shown += 1;
    }
  }
  return pictures;
}
