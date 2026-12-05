import { createContext } from 'react';
import type { CardTheme } from '../../../shared/types';
import type { Theme } from '../store/themeStore';

export const CaptureContentThemeContext = createContext<Theme | null>(null);

export function captureContentTheme(cardTheme: CardTheme): Theme {
  return cardTheme === 'light' ? 'light' : 'dark';
}
