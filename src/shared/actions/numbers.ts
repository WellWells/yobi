export function parseNumberField(raw: unknown): number | null {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function clampParsedInt(n: number | null, fallback: number, min: number, max: number): number {
  if (n === null) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function clampIntField(raw: unknown, fallback: number, min: number, max: number): number {
  return clampParsedInt(parseNumberField(raw), fallback, min, max);
}
