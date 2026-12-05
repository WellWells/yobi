import { useEffect, useRef, type RefObject } from 'react';
import { announce } from '../store/announcerStore';

export function useAnnounceOnScreen(ref: RefObject<HTMLElement | null>, enabled: boolean, scope = ''): void {
  const spoken = useRef<string | null>(null);

  useEffect(() => {
    const element = ref.current;
    const words = enabled ? element?.textContent?.trim() ?? '' : '';
    if (!words) {
      spoken.current = null;
      return;
    }
    const key = `${scope}:${words}`;
    if (key === spoken.current) return;
    spoken.current = key;
    if (element?.checkVisibility()) announce(words, { together: true });
  });
}
