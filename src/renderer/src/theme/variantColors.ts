import { defaultVariantColorsResolver, parseThemeColor, rem } from '@mantine/core';
import type { MantineTheme, VariantColorsResolver, VariantColorsResolverInput } from '@mantine/core';
import type { ThemeDef } from '../../../shared/themes';
import { contrastRatio, lerpHex } from './colorUtils';
import { backdropSurfaces } from './backdrop';
import { TEXT_MIN_CONTRAST, liftUntil, themeBackdrops } from './cssVariablesResolver';

export const TEXT_VARIANTS = new Set(['light', 'subtle', 'transparent', 'outline']);

export const STATUS_TOKEN = /^var\(--mantine-color-(success|warning|error)\)$/;

const LIGHT_ALPHA = 0.1;
const LIGHT_HOVER_ALPHA = 0.12;
const OUTLINE_HOVER_ALPHA = 0.05;

interface Label {
  text: string;
  fills: string[];
  shades?: readonly string[];
}

function readableLabel(label: Label, toward: string): string {
  const passes = (hex: string) => label.fills.every((fill) => contrastRatio(hex, fill) >= TEXT_MIN_CONTRAST);
  const candidates = [label.text, ...(label.shades ?? [])];
  const found = candidates.find(passes);
  return found ?? liftUntil(candidates[candidates.length - 1], toward, label.fills, TEXT_MIN_CONTRAST);
}

function primaryShade(theme: MantineTheme, isLight: boolean): number {
  const shade = theme.primaryShade;
  return typeof shade === 'number' ? shade : shade[isLight ? 'light' : 'dark'];
}

function paletteLabel(shades: readonly string[], variant: string, shade: number, isLight: boolean, backdrops: string[]): Label {
  const tinted = (hex: string, alpha: number) => backdrops.map((bg) => lerpHex(bg, hex, alpha));
  if (variant === 'outline') {
    const index = isLight ? shade : Math.max(shade - 4, 0);
    const text = shades[index];
    const further = isLight ? shades.slice(index + 1) : [];
    return { text, shades: further, fills: [...backdrops, ...tinted(text, OUTLINE_HOVER_ALPHA)] };
  }
  const text = shades[isLight ? 9 : 0];
  const lightFills = isLight ? [shades[1], shades[2]] : [lerpHex(shades[9], '#000000', 0.5), lerpHex(shades[9], '#000000', 0.3)];
  if (variant === 'light') return { text, fills: lightFills };
  if (variant === 'subtle') return { text, fills: [...backdrops, lightFills[1]] };
  return { text, fills: backdrops };
}

function tokenLabel(hex: string, variant: string, backdrops: string[]): Label {
  const tinted = (alpha: number) => backdrops.map((bg) => lerpHex(bg, hex, alpha));
  if (variant === 'light') return { text: hex, fills: [...tinted(LIGHT_ALPHA), ...tinted(LIGHT_HOVER_ALPHA)] };
  if (variant === 'subtle') return { text: hex, fills: [...backdrops, ...tinted(LIGHT_HOVER_ALPHA)] };
  if (variant === 'outline') return { text: hex, fills: [...backdrops, ...tinted(OUTLINE_HOVER_ALPHA)] };
  return { text: hex, fills: backdrops };
}

function labelOf(input: VariantColorsResolverInput, def: ThemeDef, backdrops: string[]): Label | null {
  const { color, theme, variant } = input;
  if (!color) return null;
  const isLight = def.light === true;
  const status = STATUS_TOKEN.exec(color);
  if (status) return tokenLabel(def.colors[status[1] as 'success' | 'warning' | 'error'], variant, backdrops);
  const parsed = parseThemeColor({ color, theme });
  if (!parsed.isThemeColor || parsed.shade !== undefined || parsed.color === theme.primaryColor) return null;
  const shades = theme.colors[parsed.color];
  if (!shades) return null;
  return paletteLabel(shades, variant, primaryShade(theme, isLight), isLight, backdrops);
}

export function readableVariantColors(def: ThemeDef): VariantColorsResolver {
  const toward = def.light === true ? '#000000' : '#ffffff';
  const backdrops = Object.values(themeBackdrops(def.colors, backdropSurfaces(def)));
  return (input) => {
    const result = defaultVariantColorsResolver(input);
    if (!TEXT_VARIANTS.has(input.variant)) return result;
    const label = labelOf(input, def, backdrops);
    if (!label) return result;
    const text = readableLabel(label, toward);
    if (text === label.text) return result;
    return {
      ...result,
      color: text,
      border: input.variant === 'outline' ? `${rem(1)} solid ${text}` : result.border,
    };
  };
}
