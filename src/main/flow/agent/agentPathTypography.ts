import { existsSync, readdirSync } from 'node:fs';
import * as path from 'node:path';

/*
 * Web chat UIs "prettify" what the model writes (an apostrophe in a file name becomes U+2019), so
 * file_read can ask for a name no file has. When the exact name is missing, a sibling whose name
 * differs only in quote, dash or space typography is the file the model meant — but only when
 * exactly one sibling matches.
 */

const TYPOGRAPHY: ReadonlyArray<readonly [RegExp, string]> = [
  [/[‘’‚‛′＇]/gu, "'"],
  [/[“”„‟″＂]/gu, '"'],
  [/[‐‑‒–—―−]/gu, '-'],
  [/[   　]/gu, ' '],
];

export function foldTypography(name: string): string {
  return TYPOGRAPHY.reduce((text, [pattern, plain]) => text.replace(pattern, plain), name).normalize('NFC');
}

/** `file` as given when it exists or nothing typographic differs; else the one sibling it meant. */
export function withTypographyFallback(file: string): string {
  // A network path is refused by the sandbox without touching the filesystem: never probe it here.
  if (/^[\\/]{2}/.test(file) || existsSync(file)) return file;
  const wanted = foldTypography(path.basename(file));
  const dir = path.dirname(file);
  // A missing root (`Q:\` on a PC with no Q: drive) is its own dirname: stop instead of recursing.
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
