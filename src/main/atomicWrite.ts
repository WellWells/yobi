import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';

let seq = 0;

function tempPathFor(file: string): string {
  return path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}-${seq++}.tmp`);
}

export async function writeFileAtomic(file: string, content: string | Uint8Array): Promise<void> {
  const tmp = tempPathFor(file);
  try {
    if (typeof content === 'string') await fs.writeFile(tmp, content, 'utf-8');
    else await fs.writeFile(tmp, content);
    await fs.rename(tmp, file);
  } catch (err: unknown) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

export function writeFileAtomicSync(file: string, content: string): void {
  const tmp = tempPathFor(file);
  try {
    fsSync.writeFileSync(tmp, content, 'utf-8');
    fsSync.renameSync(tmp, file);
  } catch (err: unknown) {
    try {
      fsSync.rmSync(tmp, { force: true });
    } catch {
    }
    throw err;
  }
}
