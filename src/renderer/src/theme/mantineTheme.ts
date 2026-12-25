import {
  createTheme, luminance, type MantineColorsTuple, type MantineThemeOverride, type VariantColorsResolver,
} from '@mantine/core';
import { themeDef, type Theme, type ThemeDef } from '../../../shared/themes';
import { contrastRatio, lerpHex } from './colorUtils';
import { BACKDROP_OPACITY, TEXT_MIN_CONTRAST, liftUntil } from './cssVariablesResolver';
import { readableVariantColors } from './variantColors';

const LUMINANCE_THRESHOLD = 0.3;
const FILLED_SHADE = 4;

function generateColors(accent: string): MantineColorsTuple {
  return [
    lerpHex(accent, '#ffffff', 0.85),
    lerpHex(accent, '#ffffff', 0.65),
    lerpHex(accent, '#ffffff', 0.45),
    lerpHex(accent, '#ffffff', 0.25),
    accent,
    lerpHex(accent, '#000000', 0.20),
    lerpHex(accent, '#000000', 0.38),
    lerpHex(accent, '#000000', 0.55),
    lerpHex(accent, '#000000', 0.70),
    lerpHex(accent, '#000000', 0.83),
  ] as unknown as MantineColorsTuple;
}

export function brandFill(def: ThemeDef): string {
  const accent = def.buttonAccent ?? def.colors.accent;
  const label = luminance(accent) > LUMINANCE_THRESHOLD ? '#000000' : '#ffffff';
  const shades = generateColors(accent);
  const readable = [shades[FILLED_SHADE], shades[FILLED_SHADE + 1]].every((fill) => contrastRatio(label, fill) >= TEXT_MIN_CONTRAST);
  return readable ? accent : liftUntil(accent, '#000000', ['#ffffff'], TEXT_MIN_CONTRAST);
}

export { BACKDROP_OPACITY };

const BACKDROP = { defaultProps: { overlayProps: { backgroundOpacity: BACKDROP_OPACITY } } };

export const KBD_SECONDARY = 'secondary';

export const TOOLTIP_MAX_WIDTH = '20rem';

const baseTheme: MantineThemeOverride = {
  autoContrast: true,
  luminanceThreshold: LUMINANCE_THRESHOLD,
  fontFamily: 'var(--font-sans)',
  fontFamilyMonospace: 'var(--font-mono)',
  headings: { textWrap: 'balance' },
  fontSizes: {
    xs: 'var(--font-size-sm)',
    sm: 'var(--font-size-md)',
  },
  radius: {
    lg: 'var(--radius-lg)',
  },
  defaultRadius: 'md',
  cursorType: 'pointer',
  respectReducedMotion: true,
  components: {
    SegmentedControl: {
      defaultProps: {
        transitionDuration: 0,
      },
    },
    Collapse: {
      defaultProps: {
        transitionDuration: 0,
      },
    },
    Tooltip: {
      defaultProps: {
        openDelay: 450,
      },
      styles: (_theme: unknown, props: { multiline?: boolean }) => (props.multiline
        ? { tooltip: { width: 'max-content', maxWidth: TOOLTIP_MAX_WIDTH, overflowWrap: 'anywhere' } }
        : {}),
    },
    Modal: BACKDROP,
    Drawer: BACKDROP,
    Badge: {
      defaultProps: {
        radius: 'sm',
      },
      styles: {
        root: { textTransform: 'none', letterSpacing: 'normal', fontWeight: 500 },
      },
    },
    Anchor: {
      defaultProps: {
        underline: 'always',
      },
    },
    Kbd: {
      styles: (_theme: unknown, props: { variant?: string }) => ({
        root: {
          fontFamily: 'var(--font-mono)',
          fontSize: 'var(--font-size-xs)',
          fontWeight: 500,
          lineHeight: 1.4,
          color: 'var(--text-muted)',
          backgroundColor: props.variant === KBD_SECONDARY ? 'transparent' : 'var(--bg-tertiary)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          padding: '1px 5px',
          boxShadow: 'none',
        },
      }),
    },
    ScrollArea: {
      defaultProps: {
        scrollbarSize: 6,
        type: 'auto',
      },
    },
  },
};

export interface YobiMantineTheme {
  theme: MantineThemeOverride;
  colorScheme: 'light' | 'dark';
}

export function buildMantineTheme(
  brand: MantineColorsTuple,
  variantColorResolver: VariantColorsResolver,
  components: MantineThemeOverride['components'] = {},
): MantineThemeOverride {
  return createTheme({
    ...baseTheme,
    primaryColor: 'brand',
    primaryShade: FILLED_SHADE,
    variantColorResolver,
    colors: { brand },
    components: { ...baseTheme.components, ...components },
  });
}

export function brandPalette(def: ThemeDef): MantineColorsTuple {
  return generateColors(brandFill(def));
}

export function getMantineTheme(yobiTheme: Theme): YobiMantineTheme {
  const def = themeDef(yobiTheme);
  const theme = buildMantineTheme(brandPalette(def), readableVariantColors(def));
  return { theme, colorScheme: def.light === true ? 'light' : 'dark' };
}
