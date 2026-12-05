import { rem } from '@mantine/core';

export const SIDEBAR_WIDTH_DEFAULT = 280;
export const SIDEBAR_WIDTH_MIN = 240;
export const SIDEBAR_WIDTH_MAX = 400;
export const VIEW_BESIDE_MIN = 560;
export const SIDEBAR_FOLD_BELOW = SIDEBAR_WIDTH_MIN / 2;

export function clampSidebarWidth(width: number): number {
  return Math.round(Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, width)));
}

export function parseSidebarWidth(raw: string | null): number {
  const width = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
  return Number.isFinite(width) && width > 0 ? clampSidebarWidth(width) : SIDEBAR_WIDTH_DEFAULT;
}

export function sidebarWidthMax(windowWidth: number): number {
  return Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, Math.floor(windowWidth - VIEW_BESIDE_MIN)));
}

export function sidebarWidthCss(width: number): string {
  return `clamp(${rem(SIDEBAR_WIDTH_MIN)}, calc(100vw - ${rem(VIEW_BESIDE_MIN)}), ${rem(width)})`;
}
