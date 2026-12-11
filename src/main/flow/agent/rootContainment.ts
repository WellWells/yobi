import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export function isWithinRoots(resolvedAbs: string, roots: readonly string[]): boolean {
  const target = path.resolve(resolvedAbs);
  return roots.some((root) => {
    const rel = path.relative(path.resolve(root), target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
}

export function isNonLocal(target: string): boolean {
  const abs = path.resolve(target);
  return abs.startsWith('\\\\') || abs.startsWith('//');
}

export async function resolveReal(target: string): Promise<string> {
  const abs = path.resolve(target);
  let head = abs;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = await fs.realpath(head);
      return tail.length > 0 ? path.join(real, ...tail.reverse()) : real;
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return abs;
      tail.push(path.basename(head));
      head = parent;
    }
  }
}

export async function isWithinRootsReal(target: string, roots: readonly string[]): Promise<boolean> {
  if (isNonLocal(target)) return false;
  const realTarget = await resolveReal(target);
  const realRoots = await Promise.all(roots.map((root) => resolveReal(root)));
  return isWithinRoots(realTarget, realRoots);
}
