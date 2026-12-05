import {
  CAPTURE_PALETTE_GROUPS,
  CAPTURE_PALETTES,
} from '../../../../../shared/capturePalettes';

export function buildCapturePaletteOptions(t: (k: string) => string) {
  return CAPTURE_PALETTE_GROUPS.map((group) => ({
    group: t(`capture.palette.${group}`),
    items: CAPTURE_PALETTES.filter((p) => p.group === group).map((p) => ({ value: p.key, label: p.label })),
  }));
}

export function withCapturePalette(
  config: Record<string, string>,
  paletteKey: string,
): Record<string, string> {
  const next: Record<string, string> = { ...config, palette: paletteKey };
  delete next.background;
  return next;
}
