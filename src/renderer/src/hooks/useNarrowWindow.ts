import { useMediaQuery } from '@mantine/hooks';
import { useSystemTextScale } from '../styles/systemTextScale';
import { FINGER_QUERY } from '../utils/touch';

export const NARROW_WINDOW_BELOW = 800;

export const NARROW_WINDOW_QUERY = `(max-width: ${NARROW_WINDOW_BELOW - 1}px)`;

const NARROW_TOUCH_SCREEN = '(max-width: 899px)';

export function useNarrowWindow(): boolean {
  const scale = useSystemTextScale();
  const finger = useMediaQuery(FINGER_QUERY, false, { getInitialValueInEffect: false });
  const pointed = scale === 1 ? NARROW_WINDOW_QUERY : `(max-width: ${NARROW_WINDOW_BELOW * scale - 1}px)`;
  return useMediaQuery(finger ? NARROW_TOUCH_SCREEN : pointed, false, { getInitialValueInEffect: false });
}
