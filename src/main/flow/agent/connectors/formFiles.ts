import { createHash } from 'node:crypto';

export function formFileIds(paths: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return paths.map((path) => {
    const count = (seen.get(path) ?? 0) + 1;
    seen.set(path, count);
    const id = createHash('sha256').update(path).digest('hex').slice(0, 12);
    return count === 1 ? id : `${id}-${count}`;
  });
}
