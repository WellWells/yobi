import type { FlowStepProgress } from '../../shared/types';
import type { FlowExecutorDeps } from './types';

export const PROGRESS_INTERVAL_MS = 500;

export interface LiveProgress {
  hooks: Pick<FlowExecutorDeps, 'onStepProgress' | 'onResearchProgress'>;
  stop: () => void;
}

export function liveProgress(outer: LiveProgress['hooks'], send: (progress: FlowStepProgress) => void): LiveProgress {
  let newest: FlowStepProgress | undefined;
  let phase = '';
  let sentAt = 0;
  let timer: NodeJS.Timeout | undefined;
  let over = false;

  const flush = (): void => {
    clearTimeout(timer);
    timer = undefined;
    if (over || !newest) return;
    sentAt = Date.now();
    send(newest);
  };
  const report = (progress: FlowStepProgress): void => {
    const next = 'phase' in progress ? progress.phase : progress.id;
    const samePhase = next === phase;
    newest = progress;
    phase = next;
    const wait = samePhase ? sentAt + PROGRESS_INTERVAL_MS - Date.now() : 0;
    if (wait <= 0) flush();
    else timer ??= setTimeout(flush, wait);
  };

  return {
    hooks: {
      onStepProgress: (progress) => {
        outer.onStepProgress?.(progress);
        if (!over) report(progress);
      },
      onResearchProgress: (progress) => {
        outer.onResearchProgress?.(progress);
        const running = progress.phases.filter((entry) => entry.status === 'running').at(-1);
        if (running && !over) report({ id: running.id, status: running.status, done: running.done, total: running.total });
      },
    },
    stop: () => {
      over = true;
      clearTimeout(timer);
    },
  };
}
