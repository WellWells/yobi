import { useMediaQuery } from '@mantine/hooks';
import { FINGER_QUERY } from '../utils/touch';
import { useNarrowWindow } from './useNarrowWindow';

export function useHandheld(): boolean {
  const narrow = useNarrowWindow();
  const finger = useMediaQuery(FINGER_QUERY, false, { getInitialValueInEffect: false });
  return narrow && finger;
}
