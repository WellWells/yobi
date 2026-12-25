import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

export async function saveStream(chunks: AsyncIterable<Uint8Array>, file: string): Promise<void> {
  const out = createWriteStream(file);
  out.on('error', () => undefined);
  try {
    await pipeline(chunks, out);
  } catch (err) {
    if (!out.closed) await new Promise<void>((resolve) => { out.once('close', () => resolve()); });
    throw err;
  }
}
