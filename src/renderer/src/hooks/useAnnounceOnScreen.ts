import { useEffect, useRef, type RefObject } from 'react';
import { announce } from '../store/announcerStore';

/**
 * Sends the element's words to the window's one live region when they appear or change, but
 * only while the element is on screen. Every view and every settings page stays mounted, so a
 * line that mounts behind `display: none` (a warning on a closed settings page, a bot that was
 * already down at launch) is counted as said without being read out over whatever the user is
 * looking at; it speaks again only when its words change while visible.
 *
 * `scope` separates otherwise equal words (a warning that turns into a success); `enabled: false`
 * forgets what was said, so the same words speak again once re-enabled.
 */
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
    // Together: two lines appearing in the same commit are separate facts, both to be heard.
    if (element?.checkVisibility()) announce(words, { together: true });
  });
}
