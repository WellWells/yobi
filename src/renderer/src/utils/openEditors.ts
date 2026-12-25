import { useEffect } from 'react';

let open = 0;
let waiting: (() => void) | null = null;

export function useOpenEditor(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    open += 1;
    return () => {
      open -= 1;
      if (open > 0) return;
      const run = waiting;
      waiting = null;
      run?.();
    };
  }, [active]);
}

export function onceNothingIsWritten(run: () => void): void {
  if (open > 0) waiting = run;
  else run();
}
