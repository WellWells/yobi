export interface ThemeColors {
  bgPrimary: string;
  bgSurface: string;
  bgElevated: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textDisabled: string;
  accent: string;
  success: string;
  warning: string;
  error: string;
}

export interface ThemeBackdrop {
  sheets: readonly [string, string, string];
  sheen: string;
  flow?: number;
}

export interface ThemeDef {
  colors: ThemeColors;
  light?: boolean;
  shiki: string;
  buttonAccent?: string;
  backdrop?: ThemeBackdrop;
}


export const THEME_DEFS = {
  dark: {
    colors: {
      bgPrimary: '#0d1117', bgSurface: '#161b22', bgElevated: '#21262d',
      border: '#30363d',
      textPrimary: '#e6edf3', textSecondary: '#c9d1d9', textMuted: '#8b949e', textDisabled: '#6e7681',
      accent: '#58a6ff',
      success: '#3fb950', warning: '#d29922', error: '#f85149',
    },
    shiki: 'github-dark',
    buttonAccent: '#0969da',
  },
  light: {
    colors: {
      bgPrimary: '#ffffff', bgSurface: '#f6f8fa', bgElevated: '#eaeef2',
      border: '#d0d7de',
      textPrimary: '#1f2328', textSecondary: '#24292f', textMuted: '#656d76', textDisabled: '#8c959f',
      accent: '#0969da',
      success: '#1a7f37', warning: '#9a6700', error: '#d1242f',
    },
    light: true,
    shiki: 'github-light',
  },
  silknight: {
    colors: {
      bgPrimary: '#0c0d11', bgSurface: '#14161c', bgElevated: '#1d2028',
      border: '#2d313c',
      textPrimary: '#eeeff3', textSecondary: '#d6d8e0', textMuted: '#b1b6c6', textDisabled: '#6f7482',
      accent: '#b3c0ee',
      success: '#6fd6a4', warning: '#e6c074', error: '#ff8a94',
    },
    shiki: 'tokyo-night',
    buttonAccent: '#5266d6',
    backdrop: { sheets: ['#1b1f2b', '#221f29', '#172228'], sheen: '#3d4559', flow: 0.8 },
  },
  silkpearl: {
    colors: {
      bgPrimary: '#f8f5f1', bgSurface: '#f1ece7', bgElevated: '#e8e1db',
      border: '#d6ccc6',
      textPrimary: '#2a2531', textSecondary: '#3a3442', textMuted: '#57515e', textDisabled: '#9a929f',
      accent: '#6f4583',
      success: '#2f7d5b', warning: '#9a6a12', error: '#b23a4c',
    },
    light: true,
    shiki: 'rose-pine-dawn',
    backdrop: { sheets: ['#f1dfe3', '#e3e0f4', '#dfeaf1'], sheen: '#fffdf8' },
  },
  aurora: {
    colors: {
      bgPrimary: '#0b1020', bgSurface: '#121a2e', bgElevated: '#1b2540',
      border: '#2c3856',
      textPrimary: '#f2f5ff', textSecondary: '#dfe5f7', textMuted: '#cdd1e0', textDisabled: '#7783a8',
      accent: '#8fe0ff',
      success: '#5fe0b0', warning: '#f0c36a', error: '#ff8597',
    },
    shiki: 'tokyo-night',
    buttonAccent: '#2d79ba',
    backdrop: { sheets: ['#223663', '#283c75', '#1f3f66'], sheen: '#2e4878', flow: 1.2 },
  },
  dracula: {
    colors: {
      bgPrimary: '#282a36', bgSurface: '#1e1f29', bgElevated: '#44475a',
      border: '#6272a4',
      textPrimary: '#f8f8f2', textSecondary: '#e2e0ff', textMuted: '#8b9ec7', textDisabled: '#6272a4',
      accent: '#bd93f9',
      success: '#50fa7b', warning: '#f1fa8c', error: '#ff5555',
    },
    shiki: 'dracula',
    buttonAccent: '#8434f4',
  },
  nord: {
    colors: {
      bgPrimary: '#2e3440', bgSurface: '#3b4252', bgElevated: '#434c5e',
      border: '#4c566a',
      textPrimary: '#eceff4', textSecondary: '#e5e9f0', textMuted: '#81a1c1', textDisabled: '#71809c',
      accent: '#88c0d0',
      success: '#a3be8c', warning: '#ebcb8b', error: '#bf616a',
    },
    shiki: 'nord',
    buttonAccent: '#4698af',
  },
  amoled: {
    colors: {
      bgPrimary: '#000000', bgSurface: '#0a0a0a', bgElevated: '#141414',
      border: '#222222',
      textPrimary: '#ffffff', textSecondary: '#e0e0e0', textMuted: '#b0b0b0', textDisabled: '#909090',
      accent: '#00b4d8',
      success: '#00e676', warning: '#ffab00', error: '#ff5252',
    },
    shiki: 'github-dark',
  },
  sepia: {
    colors: {
      bgPrimary: '#f5f0e8', bgSurface: '#ece7de', bgElevated: '#e0d8cc',
      border: '#c8bfaf',
      textPrimary: '#2c2018', textSecondary: '#3d2e20', textMuted: '#7a6a59', textDisabled: '#9b8978',
      accent: '#b5451b',
      success: '#4a7c59', warning: '#c07f1f', error: '#a63220',
    },
    light: true,
    shiki: 'solarized-light',
  },
  catppuccin: {
    colors: {
      bgPrimary: '#1e1e2e', bgSurface: '#181825', bgElevated: '#313244',
      border: '#45475a',
      textPrimary: '#cdd6f4', textSecondary: '#bac2de', textMuted: '#a6adc8', textDisabled: '#9399b2',
      accent: '#cba6f7',
      success: '#a6e3a1', warning: '#f9e2af', error: '#f38ba8',
    },
    shiki: 'catppuccin-mocha',
  },
  everforest: {
    colors: {
      bgPrimary: '#2d353b', bgSurface: '#272e33', bgElevated: '#343f44',
      border: '#475258',
      textPrimary: '#d3c6aa', textSecondary: '#c5b7a3', textMuted: '#9ca6a3', textDisabled: '#7a8478',
      accent: '#a7c080',
      success: '#a7c080', warning: '#dbbc7f', error: '#e67e80',
    },
    shiki: 'everforest-dark',
  },
  rosepine: {
    colors: {
      bgPrimary: '#faf4ed', bgSurface: '#fffaf3', bgElevated: '#f2e9e1',
      border: '#dfd7cc',
      textPrimary: '#575279', textSecondary: '#4a485b', textMuted: '#9893a5', textDisabled: '#b6b4ba',
      accent: '#907aa9',
      success: '#56949f', warning: '#ea9d34', error: '#b4637a',
    },
    light: true,
    shiki: 'rose-pine-dawn',
    buttonAccent: '#736287',
  },
  gruvbox: {
    colors: {
      bgPrimary: '#282828', bgSurface: '#1d2021', bgElevated: '#3c3836',
      border: '#504945',
      textPrimary: '#ebdbb2', textSecondary: '#d5c4a1', textMuted: '#a89984', textDisabled: '#928374',
      accent: '#fe8019',
      success: '#b8bb26', warning: '#fabd2f', error: '#fb4934',
    },
    shiki: 'gruvbox-dark-medium',
    buttonAccent: '#8b6304',
  },
  cyberpunk: {
    colors: {
      bgPrimary: '#0d0d1a', bgSurface: '#070711', bgElevated: '#12122a',
      border: '#1a1a3e',
      textPrimary: '#e0e0ff', textSecondary: '#c0c0f0', textMuted: '#a0a0dd', textDisabled: '#8080cc',
      accent: '#00e5ff',
      success: '#00ff88', warning: '#ffcc00', error: '#ff3355',
    },
    shiki: 'synthwave-84',
    buttonAccent: '#008a99',
  },
  tokyonight: {
    colors: {
      bgPrimary: '#1a1b26', bgSurface: '#16161e', bgElevated: '#24283b',
      border: '#3b4261',
      textPrimary: '#c0caf5', textSecondary: '#a9b1d6', textMuted: '#787c99', textDisabled: '#565f89',
      accent: '#7aa2f7',
      success: '#9ece6a', warning: '#e0af68', error: '#f7768e',
    },
    shiki: 'tokyo-night',
    buttonAccent: '#3d59a1',
  },
  onedark: {
    colors: {
      bgPrimary: '#282c34', bgSurface: '#21252b', bgElevated: '#2c313a',
      border: '#3e4451',
      textPrimary: '#c8ccd4', textSecondary: '#abb2bf', textMuted: '#7f848e', textDisabled: '#5c6370',
      accent: '#61afef',
      success: '#98c379', warning: '#d19a66', error: '#e06c75',
    },
    shiki: 'one-dark-pro',
  },
  monokai: {
    colors: {
      bgPrimary: '#272822', bgSurface: '#1e1f1c', bgElevated: '#3e3d32',
      border: '#49483e',
      textPrimary: '#f8f8f2', textSecondary: '#d8d8d2', textMuted: '#a59f85', textDisabled: '#75715e',
      accent: '#66d9ef',
      success: '#a6e22e', warning: '#fd971f', error: '#f92672',
    },
    shiki: 'monokai',
  },
  solarizeddark: {
    colors: {
      bgPrimary: '#002b36', bgSurface: '#073642', bgElevated: '#0e4553',
      border: '#2a5a67',
      textPrimary: '#93a1a1', textSecondary: '#839496', textMuted: '#657b83', textDisabled: '#586e75',
      accent: '#268bd2',
      success: '#859900', warning: '#b58900', error: '#dc322f',
    },
    shiki: 'solarized-dark',
  },
  solarizedlight: {
    colors: {
      bgPrimary: '#fdf6e3', bgSurface: '#eee8d5', bgElevated: '#e3dcc6',
      border: '#d1c9b0',
      textPrimary: '#073642', textSecondary: '#586e75', textMuted: '#657b83', textDisabled: '#93a1a1',
      accent: '#268bd2',
      success: '#859900', warning: '#b58900', error: '#dc322f',
    },
    light: true,
    shiki: 'solarized-light',
  },
  latte: {
    colors: {
      bgPrimary: '#eff1f5', bgSurface: '#e6e9ef', bgElevated: '#dce0e8',
      border: '#bcc0cc',
      textPrimary: '#4c4f69', textSecondary: '#5c5f77', textMuted: '#7c7f93', textDisabled: '#9ca0b0',
      accent: '#8839ef',
      success: '#40a02b', warning: '#df8e1d', error: '#d20f39',
    },
    light: true,
    shiki: 'catppuccin-latte',
  },
  highcontrast: {
    colors: {
      bgPrimary: '#000000', bgSurface: '#101010', bgElevated: '#1a1a1a',
      border: '#b8b8b8',
      textPrimary: '#ffffff', textSecondary: '#f0f0f0', textMuted: '#d4d4d4', textDisabled: '#9d9d9d',
      accent: '#ffd700',
      success: '#2ee66b', warning: '#ff8c00', error: '#ff4d4d',
    },
    shiki: 'github-dark-high-contrast',
  },
  iosDark: {
    colors: {
      bgPrimary: '#000000', bgSurface: '#1c1c1e', bgElevated: '#2c2c2e',
      border: '#38383a',
      textPrimary: '#ffffff', textSecondary: '#ebebf0', textMuted: '#98989f', textDisabled: '#636366',
      accent: '#0a84ff',
      success: '#30d158', warning: '#ff9f0a', error: '#ff453a',
    },
    shiki: 'github-dark',
  },
  iosLight: {
    colors: {
      bgPrimary: '#ffffff', bgSurface: '#f2f2f7', bgElevated: '#e5e5ea',
      border: '#c6c6c8',
      textPrimary: '#000000', textSecondary: '#3c3c43', textMuted: '#6c6c70', textDisabled: '#8e8e93',
      accent: '#007aff',
      success: '#34c759', warning: '#ff9500', error: '#ff3b30',
    },
    light: true,
    shiki: 'github-light',
  },
  androidDark: {
    colors: {
      bgPrimary: '#131314', bgSurface: '#1e1f20', bgElevated: '#282a2c',
      border: '#444746',
      textPrimary: '#e3e3e3', textSecondary: '#c4c7c5', textMuted: '#a8abb0', textDisabled: '#757775',
      accent: '#a8c7fa',
      success: '#6dd58c', warning: '#fdd663', error: '#f2b8b5',
    },
    shiki: 'github-dark',
    buttonAccent: '#0b57d0',
  },
  androidLight: {
    colors: {
      bgPrimary: '#ffffff', bgSurface: '#f0f4f9', bgElevated: '#e1e7f0',
      border: '#c4c7c5',
      textPrimary: '#1f1f1f', textSecondary: '#444746', textMuted: '#5f6368', textDisabled: '#8e918f',
      accent: '#0b57d0',
      success: '#146c2e', warning: '#8a5a00', error: '#b3261e',
    },
    light: true,
    shiki: 'github-light',
  },
} as const satisfies Record<string, ThemeDef>;

export type Theme = keyof typeof THEME_DEFS;

export const NATIVE_THEMES = {
  ios: { light: 'iosLight', dark: 'iosDark' },
  android: { light: 'androidLight', dark: 'androidDark' },
} as const satisfies Record<string, Record<'light' | 'dark', Theme>>;

export type NativeTheme = (typeof NATIVE_THEMES)[keyof typeof NATIVE_THEMES]['light' | 'dark'];

export type PickableTheme = Exclude<Theme, NativeTheme>;

export type ThemePreference = PickableTheme | 'auto';

export const VALID_THEMES = Object.keys(THEME_DEFS) as readonly Theme[];

const NATIVE: ReadonlySet<string> = new Set(Object.values(NATIVE_THEMES).flatMap((pair) => Object.values(pair)));

export const PICKABLE_THEMES = VALID_THEMES.filter((theme): theme is PickableTheme => !NATIVE.has(theme));

export function themeDef(theme: Theme): ThemeDef {
  return THEME_DEFS[theme];
}

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && Object.hasOwn(THEME_DEFS, value);
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'auto' || (PICKABLE_THEMES as readonly unknown[]).includes(value);
}

export function effectiveTheme(preference: string, prefersDark: boolean): Theme {
  return isTheme(preference) ? preference : prefersDark ? 'dark' : 'light';
}

export function themeBackground(preference: string, prefersDark: boolean): string {
  return themeDef(effectiveTheme(preference, prefersDark)).colors.bgPrimary;
}
