import { useMediaQuery } from '@mantine/hooks';
import { useSystemTextScale } from '../styles/systemTextScale';

export const NARROW_WINDOW_BELOW = 800;

export const NARROW_WINDOW_QUERY = `(max-width: ${NARROW_WINDOW_BELOW - 1}px)`;

export function useNarrowWindow(): boolean {
  const scale = useSystemTextScale();
  return useMediaQuery(scale === 1 ? NARROW_WINDOW_QUERY : `(max-width: ${NARROW_WINDOW_BELOW * scale - 1}px)`, false, { getInitialValueInEffect: false });
}
