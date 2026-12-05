import type { Task } from '../../shared/types';

export class TaskStoppedError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} was stopped by the user`);
    this.name = 'TaskStoppedError';
  }
}

const controllers = new WeakMap<Task, AbortController>();

function controllerFor(task: Task): AbortController {
  let controller = controllers.get(task);
  if (!controller) {
    controller = new AbortController();
    controllers.set(task, controller);
  }
  return controller;
}

export function taskStopSignal(task: Task): AbortSignal {
  return controllerFor(task).signal;
}

export function stopTask(task: Task): void {
  controllerFor(task).abort(new TaskStoppedError(task.id));
}

export function wasStopped(task: Task): boolean {
  return controllers.get(task)?.signal.aborted === true;
}

export function throwIfStopped(task: Task): void {
  if (wasStopped(task)) throw new TaskStoppedError(task.id);
}

const STOP_RETRY_MS = 1_000;

export function stopPageOnAbort(
  signal: AbortSignal,
  click: () => Promise<boolean>,
  onResult: (clicked: boolean) => void,
  retryMs = STOP_RETRY_MS,
): () => void {
  let ended = false;
  let tried = false;
  let clicked = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = async (): Promise<void> => {
    if (ended) return;
    tried = true;
    clicked = await click().catch(() => false);
    if (ended) return;
    if (clicked) {
      onResult(true);
      return;
    }
    timer = setTimeout(() => { void attempt(); }, retryMs);
  };
  const onAbort = (): void => { void attempt(); };
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  return () => {
    if (ended) return;
    ended = true;
    if (timer) clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
    if (tried && !clicked) onResult(false);
  };
}
