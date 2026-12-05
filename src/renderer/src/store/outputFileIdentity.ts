import type { OutputFile } from '../../../shared/types';

export function sameOutputFile(a: OutputFile, b: OutputFile): boolean {
  if (a === b) return true;
  const keys = Object.keys(a) as (keyof OutputFile)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

export function keepUnchangedFiles(previous: OutputFile[], incoming: OutputFile[]): OutputFile[] {
  const byPath = new Map(previous.map((file) => [file.path, file]));
  let changed = previous.length !== incoming.length;
  const next = incoming.map((file, index) => {
    const before = byPath.get(file.path);
    if (before && sameOutputFile(before, file)) {
      if (previous[index] !== before) changed = true;
      return before;
    }
    changed = true;
    return file;
  });
  return changed ? next : previous;
}

export function sameKeys(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key));
}
