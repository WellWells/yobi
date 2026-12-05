export const LINE_RANGE_PRESETS = ['all', 'today', 'yesterday', 'last7d', 'last30d', 'custom'] as const;

export type LineRangePreset = (typeof LINE_RANGE_PRESETS)[number];

export function isLineRangePreset(value: string): value is LineRangePreset {
  return (LINE_RANGE_PRESETS as readonly string[]).includes(value);
}
