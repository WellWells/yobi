export function at(node: unknown, ...path: number[]): unknown {
  let current = node;
  for (const index of path) {
    if (!Array.isArray(current)) return undefined;
    current = current[index];
  }
  return current;
}

export function textAt(node: unknown, ...path: number[]): string {
  const value = at(node, ...path);
  return typeof value === 'string' ? value.trim() : '';
}

export function numberAt(node: unknown, ...path: number[]): number | null {
  const value = at(node, ...path);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function listAt(node: unknown, ...path: number[]): unknown[] {
  const value = at(node, ...path);
  return Array.isArray(value) ? value : [];
}

export function parseGoogleJson(raw: string): unknown {
  try {
    return JSON.parse(raw.replace(/^\)\]\}'\s*/, ''));
  } catch {
    return null;
  }
}
