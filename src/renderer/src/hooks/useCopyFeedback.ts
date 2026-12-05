import { useCallback, useEffect, useRef, useState } from 'react';
import { clipboardApi } from '../api/electronApi';
import { announce } from '../store/announcerStore';
import { useI18nStore } from '../store/i18nStore';
import { showAppNotice } from './useUiNotifications';

export const COPIED_RESET_MS = 1_600;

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

export function useCopyFeedback(resetMs: number = COPIED_RESET_MS): {
  copied: boolean;
  copy: (text: string) => Promise<boolean>;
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
    if (!mounted.current) return ok;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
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
