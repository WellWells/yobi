import { existsSync, readdirSync } from 'node:fs';
import * as path from 'node:path';

const TYPOGRAPHY: ReadonlyArray<readonly [RegExp, string]> = [
  [/[‘’‚‛′＇]/gu, "'"],
  [/[“”„‟″＂]/gu, '"'],
  [/[‐‑‒–—―−]/gu, '-'],
  [/[   　]/gu, ' '],
];

export function foldTypography(name: string): string {
  return TYPOGRAPHY.reduce((text, [pattern, plain]) => text.replace(pattern, plain), name).normalize('NFC');
}

export function withTypographyFallback(file: string): string {
  if (/^[\\/]{2}/.test(file) || existsSync(file)) return file;
  const wanted = foldTypography(path.basename(file));
  const dir = path.dirname(file);
  if (dir === file) return file;
  if (!existsSync(dir)) {
    const parent = withTypographyFallback(dir);
    if (parent === dir) return file;
    return withTypographyFallback(path.join(parent, path.basename(file)));
  }
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return file;
  }
  const matches = names.filter((name) => foldTypography(name) === wanted);
  return matches.length === 1 ? path.join(dir, matches[0]) : file;
}
