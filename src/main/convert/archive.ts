import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import AdmZip from 'adm-zip';

export const ZIP_MAX_BYTES = 200 * 1024 * 1024;
export const ZIP_MAX_FILES = 100;

export function zipEntryNames(files: readonly string[]): string[] {
  const used = new Set<string>();
  return files.map((file) => {
    const { name, ext } = path.parse(file);
    let candidate = `${name}${ext}`;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${name} (${n})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

export async function zipFiles(files: readonly string[]): Promise<Buffer> {
  if (files.length > ZIP_MAX_FILES) throw new Error(`A zip holds ${ZIP_MAX_FILES} files at most.`);
  let total = 0;
  const zip = new AdmZip();
  const names = zipEntryNames(files);
  for (const [i, file] of files.entries()) {
    const data = await fs.readFile(file);
    total += data.length;
    if (total > ZIP_MAX_BYTES) throw new Error(`The files are larger than ${ZIP_MAX_BYTES / 1024 / 1024} MB together.`);
    zip.addFile(names[i], data);
  }
  return zip.toBufferPromise();
}

export const QR_MAX_CHARS = 1_000;

export async function qrPng(text: string): Promise<Buffer> {
  const value = text.trim();
  if (!value) throw new Error('Write the text or link the QR code should hold in "content".');
  if (Array.from(value).length > QR_MAX_CHARS) throw new Error(`A QR code holds ${QR_MAX_CHARS} characters at most here; shorten "content" (a link is best).`);
  const QRCode = await import('qrcode');
  return QRCode.toBuffer(value, { type: 'png', errorCorrectionLevel: 'M', margin: 4, width: 512 });
}
