export function parseNumberField(raw: unknown): number | null {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function clampIntField(raw: unknown, fallback: number, min: number, max: number): number {
  const n = parseNumberField(raw);
  if (n === null) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}
