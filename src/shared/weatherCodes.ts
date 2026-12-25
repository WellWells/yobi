const SEVERITY_GROUPS: ReadonlyArray<readonly number[]> = [
  [0], [1], [2], [3], [45, 48], [51], [53],
  [61, 66, 68, 71, 80, 85, 77, 56], [63, 73, 81, 55], [65, 67, 75, 82, 86, 57], [95], [96], [99],
];
const SEVERITY = new Map<number, number>(SEVERITY_GROUPS.flatMap((codes, rank) => codes.map((code) => [code, rank + 1] as const)));

export function severityOf(code: number): number {
  return SEVERITY.get(code) ?? 0;
}

export function dominantCode(codes: readonly (number | null | undefined)[]): number | null {
  const counts = new Map<number, number>();
  for (const code of codes) if (typeof code === 'number') counts.set(code, (counts.get(code) ?? 0) + 1);
  let best: number | null = null;
  for (const [code, count] of counts) {
    if (best === null) { best = code; continue; }
    const diff = severityOf(code) - severityOf(best);
    if (diff > 0 || (diff === 0 && count > (counts.get(best) ?? 0))) best = code;
  }
  return best;
}

export const SKIES = ['clear', 'mostlyClear', 'partlyCloudy', 'overcast', 'fog', 'drizzle', 'rain', 'heavyRain', 'showers', 'freezing', 'sleet', 'snow', 'thunder'] as const;
export type Sky = (typeof SKIES)[number];

const SKY_CODES: Readonly<Record<Sky, readonly number[]>> = {
  clear: [0], mostlyClear: [1], partlyCloudy: [2], overcast: [3], fog: [45, 48],
  drizzle: [51, 53, 55], rain: [61, 63], heavyRain: [65, 82], showers: [80, 81],
  freezing: [56, 57, 66, 67], sleet: [68], snow: [71, 73, 75, 77, 85, 86], thunder: [95, 96, 99],
};
const SKY_OF = new Map<number, Sky>(SKIES.flatMap((sky) => SKY_CODES[sky].map((code) => [code, sky] as const)));

export const skyOf = (code: number | null): Sky | null => (code === null ? null : SKY_OF.get(code) ?? null);
