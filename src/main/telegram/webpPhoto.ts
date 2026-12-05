import * as path from 'node:path';
import { webpFileAsJpeg as decodeWebpFile, type WebpDecoder } from '../webpJpeg';

export type { WebpDecoder } from '../webpJpeg';

const MAX_EDGE = 2_560;
const JPEG_QUALITY = 90;

export function webpFileAsJpeg(file: string, decode: WebpDecoder): Promise<Buffer | null> {
  return decodeWebpFile(file, decode, MAX_EDGE, JPEG_QUALITY);
}

export function jpegName(file: string): string {
  return `${path.parse(file).name}.jpg`;
}
