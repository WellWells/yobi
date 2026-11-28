import { useEffect, useState } from 'react';
import { systemApi } from '../api/electronApi';
import type { LogFilter } from '../../../shared/logLine';

const TYPING_DEBOUNCE_MS = 250;

interface LogHistory {
  /** Earlier lines matching the filter, oldest first. */
  lines: string[];
  truncated: boolean;
  since: string;
  loading: boolean;
}

const NONE: LogHistory = { lines: [], truncated: false, since: '', loading: false };

/**
 * The lines written before this session's, from the log files. Main searches all of them for the
 * filter, so a failure from two days ago is found even though the page itself only ever holds the
 * lines since Yobi started. Read while the page is on screen; `before` is the oldest line it holds.
 */
export function useLogHistory(
  filter: LogFilter,
  { enabled, before }: { enabled: boolean; before: string | undefined },
): LogHistory {
  const [history, setHistory] = useState<LogHistory>(NONE);

  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    setHistory((current) => ({ ...current, loading: true }));
    const timer = setTimeout(() => {
      systemApi.getLogHistory({ ...filter, levels: [...filter.levels], before }).then(
        (result) => {
          if (!stale) setHistory({ ...result, loading: false });
        },
        (err: unknown) => {
          console.error('Failed to read the log files:', err);
          if (!stale) setHistory((current) => ({ ...current, loading: false }));
        },
      );
    }, filter.query ? TYPING_DEBOUNCE_MS : 0);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [enabled, filter, before]);

  return history;
}
