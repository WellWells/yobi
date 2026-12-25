import { DEFAULT_THEME } from '@mantine/core';
import type { CSSVariablesResolver } from '@mantine/core';
import { PICKABLE_THEMES, THEME_DEFS, themeDef } from '../../../shared/themes';
import type { PickableTheme, Theme, ThemeColors, ThemeDef } from '../../../shared/themes';
import { backdropLayers, backdropSurfaces } from './backdrop';
import { contrastRatio, lerpHex, hexToRgba, relativeLuminance } from './colorUtils';
import { flowStepColorVars } from './flowStepColors';

const ACCENT_DIM_ALPHA = 0.15;
const HOVER_SHIFT = 0.12;

export const BRAND_LIGHT_ALPHA = 0.15;
export const BRAND_LIGHT_HOVER_ALPHA = 0.22;
export const BRAND_LIGHT_MIN_CONTRAST = 4.5;
export const BRAND_LIGHT_LIFT_STEPS = 20;

export const TEXT_MIN_CONTRAST = 4.5;
export const NON_TEXT_MIN_CONTRAST = 3;
export const LIFT_STEPS = 20;

export const BACKDROP_OPACITY = 0.55;

interface ThemeCssVars {
  '--bg-primary': string;
  '--bg-secondary': string;
  '--bg-tertiary': string;
  '--bg-popup': string;
  '--shadow-popup': string;
  '--border': string;
  '--border-control': string;
  '--focus-ring': string;
  '--text-primary': string;
  '--text-secondary': string;
  '--text-muted': string;
  '--text-disabled': string;
  '--accent': string;
  '--accent-text': string;
  '--accent-dim': string;
  '--danger-text': string;
  '--caption-on-backdrop': string;
  '--success': string;
  '--warning': string;
  '--success-text': string;
  '--warning-text': string;
  '--error-text': string;
  '--error': string;
  '--bg-hover': string;
  '--border-hover': string;
  '--code-bg': string;
  '--selection-bg': string;
}

function hoverColor(base: ThemeColors, isLight: boolean): string {
  return lerpHex(base.bgElevated, isLight ? '#000000' : '#ffffff', HOVER_SHIFT);
}

export const POPUP_MIN_CONTRAST = 1.25;
const POPUP_LIFT_STEPS = 100;

export function popupColor(base: ThemeColors): string {
  const opensOver = [base.bgPrimary, base.bgSurface];
  const lightest = [...opensOver, base.bgElevated].reduce((a, b) => (relativeLuminance(b) > relativeLuminance(a) ? b : a));
  for (let step = 0; step <= POPUP_LIFT_STEPS; step += 1) {
    const candidate = lerpHex(lightest, '#ffffff', step / POPUP_LIFT_STEPS);
    if (opensOver.every((bg) => contrastRatio(candidate, bg) >= POPUP_MIN_CONTRAST)) return candidate;
  }
  return '#ffffff';
}

function popupShadow(isLight: boolean): string {
  return isLight
    ? '0 10px 28px rgba(0, 0, 0, 0.12), 0 2px 6px rgba(0, 0, 0, 0.06)'
    : '0 10px 28px rgba(0, 0, 0, 0.5), 0 2px 6px rgba(0, 0, 0, 0.3)';
}

export function liftUntil(color: string, toward: string, backgrounds: readonly string[], min: number): string {
  for (let step = 0; step <= LIFT_STEPS; step += 1) {
    const candidate = lerpHex(color, toward, step / LIFT_STEPS);
    if (backgrounds.every((bg) => contrastRatio(candidate, bg) >= min)) return candidate;
  }
  return toward;
}

export function themeBackdrops(base: ThemeColors, extra: readonly string[] = []): Record<string, string> {
  const drawn = Object.fromEntries(extra.flatMap((color, index) => [
    [`backdrop${index}`, color],
    [`selectedRowOnBackdrop${index}`, lerpHex(color, base.accent, ACCENT_DIM_ALPHA)],
  ]));
  return {
    ...drawn,
    page: base.bgPrimary,
    surface: base.bgSurface,
    elevated: base.bgElevated,
    popup: popupColor(base),
    selectedRowOnPage: lerpHex(base.bgPrimary, base.accent, ACCENT_DIM_ALPHA),
    selectedRowOnSurface: lerpHex(base.bgSurface, base.accent, ACCENT_DIM_ALPHA),
  };
}

function focusBackdrops(base: ThemeColors, isLight: boolean, extra: readonly string[]): string[] {
  return [...Object.values(themeBackdrops(base, extra)), hoverColor(base, isLight)];
}

const DANGER_SHADE = 6;

function dangerText(base: ThemeColors, isLight: boolean, extra: readonly string[]): string {
  const red = DEFAULT_THEME.colors.red;
  const fills = focusBackdrops(base, isLight, extra);
  const shades = isLight ? red.slice(DANGER_SHADE) : red.slice(0, DANGER_SHADE + 1).reverse();
  const found = shades.find((hex) => fills.every((bg) => contrastRatio(hex, bg) >= TEXT_MIN_CONTRAST));
  return found ?? liftUntil(shades[shades.length - 1], isLight ? '#000000' : '#ffffff', fills, TEXT_MIN_CONTRAST);
}

export function dimmedBackdrops(base: ThemeColors, extra: readonly string[] = []): string[] {
  return [base.bgPrimary, base.bgSurface, base.bgElevated, ...extra].map((bg) => lerpHex(bg, '#000000', BACKDROP_OPACITY));
}

function captionOnBackdrop(base: ThemeColors, extra: readonly string[]): string {
  const dimmed = dimmedBackdrops(base, extra);
  const fills = [...dimmed, ...dimmed.map((bg) => lerpHex(bg, base.accent, BRAND_LIGHT_HOVER_ALPHA))];
  return liftUntil(base.textPrimary, '#ffffff', fills, TEXT_MIN_CONTRAST);
}

export const STATUS_TINT_ALPHA = 0.15;

function statusText(tone: string, base: ThemeColors, isLight: boolean, extra: readonly string[]): string {
  const tinted = [base.bgPrimary, base.bgSurface, base.bgElevated, ...extra].map((bg) => lerpHex(bg, tone, STATUS_TINT_ALPHA));
  return liftUntil(tone, isLight ? '#000000' : '#ffffff', [...focusBackdrops(base, isLight, extra), ...tinted], TEXT_MIN_CONTRAST);
}

function expandTheme(def: ThemeDef): ThemeCssVars {
  const base = def.colors;
  const isLight = def.light === true;
  const extra = backdropSurfaces(def);
  const toward = isLight ? '#000000' : '#ffffff';
  const textBackdrops = Object.values(themeBackdrops(base, extra));
  const controlBackdrops = [base.bgPrimary, base.bgSurface, base.bgElevated, ...extra];
  const readable = (color: string) => liftUntil(color, toward, textBackdrops, TEXT_MIN_CONTRAST);
  return {
    '--bg-primary': base.bgPrimary,
    '--bg-secondary': base.bgSurface,
    '--bg-tertiary': base.bgElevated,
    '--bg-popup': popupColor(base),
    '--shadow-popup': popupShadow(isLight),
    '--border': base.border,
    '--border-control': liftUntil(base.border, toward, controlBackdrops, NON_TEXT_MIN_CONTRAST),
    '--focus-ring': liftUntil(base.accent, toward, focusBackdrops(base, isLight, extra), NON_TEXT_MIN_CONTRAST),
    '--text-primary': readable(base.textPrimary),
    '--text-secondary': readable(base.textSecondary),
    '--text-muted': readable(base.textMuted),
    '--text-disabled': base.textDisabled,
    '--accent': base.accent,
    '--accent-text': readable(base.accent),
    '--danger-text': dangerText(base, isLight, extra),
    '--caption-on-backdrop': captionOnBackdrop(base, extra),
    '--success': base.success,
    '--warning': base.warning,
    '--error': base.error,
    '--success-text': statusText(base.success, base, isLight, extra),
    '--warning-text': statusText(base.warning, base, isLight, extra),
    '--error-text': statusText(base.error, base, isLight, extra),
    '--accent-dim': hexToRgba(base.accent, ACCENT_DIM_ALPHA),
    '--selection-bg': hexToRgba(base.accent, isLight ? 0.18 : 0.25),
    '--bg-hover': hoverColor(base, isLight),
    '--border-hover': lerpHex(base.border, toward, 0.25),
    '--code-bg': base.bgSurface,
  };
}

function liftUntilReadable(color: string, backgrounds: readonly string[]): string {
  for (let step = 0; step <= BRAND_LIGHT_LIFT_STEPS; step += 1) {
    const candidate = lerpHex(color, '#ffffff', step / BRAND_LIGHT_LIFT_STEPS);
    if (backgrounds.every((bg) => contrastRatio(candidate, bg) >= BRAND_LIGHT_MIN_CONTRAST)) return candidate;
  }
  return '#ffffff';
}

function brandLightAlpha(base: ThemeColors): number {
  const off = relativeLuminance(base.bgSurface);
  let alpha = BRAND_LIGHT_ALPHA;
  while (alpha < 0.5 && relativeLuminance(lerpHex(base.bgPrimary, base.accent, alpha)) <= off) alpha += 0.01;
  return Number(alpha.toFixed(2));
}

function brandLightVars(def: ThemeDef): Record<string, string> {
  const base = def.colors;
  const isLight = def.light === true;
  if (isLight) return {};
  const alpha = brandLightAlpha(base);
  const hoverAlpha = Number((alpha + BRAND_LIGHT_HOVER_ALPHA - BRAND_LIGHT_ALPHA).toFixed(2));
  const backdrops = [
    base.bgPrimary,
    base.bgSurface,
    base.bgElevated,
    hoverColor(base, isLight),
    lerpHex(base.bgPrimary, base.accent, ACCENT_DIM_ALPHA),
    lerpHex(base.bgSurface, base.accent, ACCENT_DIM_ALPHA),
    ...backdropSurfaces(def),
  ];
  const fills = backdrops.flatMap((bg) => [
    lerpHex(bg, base.accent, alpha),
    lerpHex(bg, base.accent, hoverAlpha),
  ]);
  return {
    '--mantine-color-brand-light': hexToRgba(base.accent, alpha),
    '--mantine-color-brand-light-hover': hexToRgba(base.accent, hoverAlpha),
    '--mantine-color-brand-light-color': liftUntilReadable(base.accent, fills),
  };
}

export interface ThemeSwatch {
  theme: PickableTheme;
  background: string;
  accent: string;
  border: string;
}

export const THEME_SWATCHES: readonly ThemeSwatch[] = PICKABLE_THEMES.map((theme) => ({
  theme,
  background: backdropLayers(themeDef(theme))?.swatch ?? THEME_DEFS[theme].colors.bgPrimary,
  accent: THEME_DEFS[theme].colors.accent,
  border: THEME_DEFS[theme].colors.border,
}));

export function buildCssVariablesResolver(yobiTheme: Theme): CSSVariablesResolver {
  const def = themeDef(yobiTheme);
  const isLight = def.light === true;
  const colors = expandTheme(def);

  const allVars = {
    ...flowStepColorVars(def.colors, isLight),
    '--bg-primary': colors['--bg-primary'],
    '--bg-secondary': colors['--bg-secondary'],
    '--bg-tertiary': colors['--bg-tertiary'],
    '--bg-popup': colors['--bg-popup'],
    '--shadow-popup': colors['--shadow-popup'],
    '--border': colors['--border'],
    '--border-control': colors['--border-control'],
    '--focus-ring': colors['--focus-ring'],
    '--text-primary': colors['--text-primary'],
    '--text-secondary': colors['--text-secondary'],
    '--text-muted': colors['--text-muted'],
    '--text-disabled': colors['--text-disabled'],
    '--accent': colors['--accent'],
    '--accent-text': colors['--accent-text'],
    '--accent-dim': colors['--accent-dim'],
    '--danger-text': colors['--danger-text'],
    '--caption-on-backdrop': colors['--caption-on-backdrop'],
    '--success': colors['--success'],
    '--warning': colors['--warning'],
    '--success-text': colors['--success-text'],
    '--warning-text': colors['--warning-text'],
    '--error-text': colors['--error-text'],
    '--error': colors['--error'],
    '--bg-hover': colors['--bg-hover'],
    '--border-hover': colors['--border-hover'],
    '--code-bg': colors['--code-bg'],
    '--selection-bg': colors['--selection-bg'],

    '--mantine-color-body': colors['--bg-primary'],
    '--mantine-color-text': colors['--text-primary'],
    '--mantine-color-dimmed': colors['--text-muted'],
    '--mantine-color-placeholder': colors['--text-muted'],
    '--mantine-color-default': colors['--bg-secondary'],
    '--mantine-color-default-hover': colors['--bg-hover'],
    '--mantine-color-default-color': colors['--text-secondary'],
    '--mantine-color-default-border': colors['--border'],

    '--mantine-color-action-hover': colors['--bg-hover'],
    '--mantine-color-action-active': colors['--accent-dim'],

    '--mantine-color-bg-tertiary': colors['--bg-tertiary'],
    '--mantine-color-accent': colors['--accent'],
    '--mantine-color-accent-text': colors['--accent-text'],
    '--mantine-color-accent-dim': colors['--accent-dim'],
    '--mantine-color-border-hover': colors['--border-hover'],
    '--mantine-color-success': colors['--success'],
    '--mantine-color-warning': colors['--warning'],
    '--mantine-color-error': colors['--error'],
  };

  const paletteHoverOverrides: Record<string, string> = isLight
    ? {
      '--mantine-color-gray-0': colors['--bg-hover'],
      '--mantine-color-gray-1': colors['--bg-hover'],
    }
    : {
      '--mantine-color-dark-4': colors['--bg-hover'],
      '--mantine-color-dark-6': colors['--bg-hover'],
      '--mantine-color-dark-7': colors['--bg-hover'],
    };

  const schemeVars = { ...allVars, ...paletteHoverOverrides, ...brandLightVars(def) };

  return () => ({
    variables: allVars,
    light: isLight ? schemeVars : {},
    dark: !isLight ? schemeVars : {},
  });
}
