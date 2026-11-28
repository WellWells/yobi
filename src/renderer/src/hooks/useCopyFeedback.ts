import { useCallback, useEffect, useRef, useState } from 'react';
import { clipboardApi } from '../api/electronApi';
import { announce } from '../store/announcerStore';
import { useI18nStore } from '../store/i18nStore';
import { showAppNotice } from './useUiNotifications';

/** How long a copy button shows its tick after the last successful copy. */
export const COPIED_RESET_MS = 1_600;

/**
 * Writes text to the clipboard and says so when it could not: main can be refused the clipboard
 * (another app holding it, a locked session), and a button that still said "Copied" would leave
 * the reader pasting stale text. Success is left to the caller, which either shows its own notice
 * or a tick (`useCopyFeedback`).
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  let ok = false;
  try {
    ok = await clipboardApi.copyText(text);
  } catch {
    ok = false;
  }
  if (!ok) showAppNotice({ message: useI18nStore.getState().t('common.copyFailed'), level: 'error' });
  return ok;
}

/**
 * A copy button's state: `copied` turns on only when the clipboard really took the text, is
 * announced through the window's live region, and turns off `resetMs` after the last click — a
 * repeat click restarts the one timer rather than stacking another.
 */
export function useCopyFeedback(resetMs: number = COPIED_RESET_MS): {
  copied: boolean;
  copy: (text: string) => Promise<boolean>;
  /** Takes the tick down now, e.g. when a dialog reopens for something new to copy. */
  reset: () => void;
} {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const t = useI18nStore((s) => s.t);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, []);

  const reset = useCallback((): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    setCopied(false);
  }, []);

  const copy = useCallback(async (text: string): Promise<boolean> => {
    const ok = await copyToClipboard(text);
    if (ok) announce(t('common.copied'));
    // The button can be gone by the time main answers; the copy still happened, but no tick.
    if (!mounted.current) return ok;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    // A failure right after a success must not leave the earlier tick standing.
    setCopied(ok);
    if (!ok) return false;
    timer.current = setTimeout(() => {
      timer.current = null;
      setCopied(false);
    }, resetMs);
    return true;
  }, [resetMs, t]);

  return { copied, copy, reset };
}
