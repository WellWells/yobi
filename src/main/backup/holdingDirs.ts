import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

const RANDOM_BYTES = 6;

function prefixOf(root: string): string {
  return `.${path.basename(root)}.restore-`;
}

export function holdingDirFor(root: string): string {
  return path.join(path.dirname(root), `${prefixOf(root)}${randomBytes(RANDOM_BYTES).toString('hex')}`);
}

export async function leftHoldingDirs(root: string): Promise<string[]> {
  const at = path.resolve(root);
  const parent = path.dirname(at);
  const names = await fs.readdir(parent).catch((): string[] => []);
  return names
    .filter((name) => name.startsWith(prefixOf(at)) && /^[0-9a-f]{12}$/.test(name.slice(prefixOf(at).length)))
    .map((name) => path.join(parent, name));
}
