import { AsyncResource } from 'node:async_hooks';
import type { QueueState, QueueTaskItem, Task } from '../shared/types';
import { compactPreview } from '../shared/textBudget';
import { markConversationBusy } from './conversationBusy';
import { stopTask } from './chat/taskStop';
import { isTempChatMode } from './tempChat';
import { asAskedNow } from './tempChatScope';
import type { BotWork } from './botChat/botWork';

type QueueListener = (state: QueueState) => void;

const STOPPED_BEFORE_QUEUED_CAP = 32;

export class TaskHardTimeoutError extends Error {
  constructor(taskId: string, readonly timeoutMinutes: number) {
    super(`Task ${taskId} exceeded hard timeout of ${timeoutMinutes} min`);
    this.name = 'TaskHardTimeoutError';
  }
}

export class TaskSkippedError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} was skipped by the user`);
    this.name = 'TaskSkippedError';
  }
}

export class QueueManager {
  private queue: Task[] = [];
  private running = false;
  private activeTask: Task | null = null;
  private listener: QueueListener | null = null;
  private discardListener: ((task: Task) => void) | null = null;
  private skipCurrentTask: (() => void) | null = null;
  private readonly stoppedBeforeQueued = new Set<string>();
  private readonly busyReleases = new Map<Task, () => void>();
  private readonly asAsker = new WeakMap<Task, <T>(work: () => T) => T>();
  private readonly TASK_HARD_TIMEOUT_MS = 10 * 60_000;

  private worker: (task: Task) => Promise<void>;
  private onTaskError: ((task: Task, err: unknown) => void) | null;

  constructor(worker: (task: Task) => Promise<void>, onTaskError?: (task: Task, err: unknown) => void) {
    this.worker = worker;
    this.onTaskError = onTaskError ?? null;
  }

  onUpdate(listener: QueueListener): void {
    this.listener = listener;
  }

  onDiscard(listener: (task: Task) => void): void {
    this.discardListener = listener;
  }

  enqueue(task: Task, request?: Pick<BotWork, 'signal' | 'finish'>): void {
    this.asAsker.set(task, asAskedNow(() => AsyncResource.bind(<T>(work: () => T): T => work())));
    task.temporaryChat ??= isTempChatMode();
    if (task.sendId && this.stoppedBeforeQueued.delete(task.sendId)) {
      stopTask(task);
      this.discardListener?.(task);
      return;
    }
    const release = task.conversationPath ? markConversationBusy(task.conversationPath, 'sending', task.sendId) : undefined;
    this.busyReleases.set(task, () => {
      release?.();
      request?.finish();
    });
    request?.signal.addEventListener('abort', () => this.endTask(task), { once: true });
    this.queue.push(task);
    this.notify();
    this.drain();
  }

  private releaseBusy(task: Task): void {
    this.busyReleases.get(task)?.();
    this.busyReleases.delete(task);
  }

  private endTask(task: Task): boolean {
    stopTask(task);
    if (this.activeTask !== task) return this.cancel(task.id);
    this.skipCurrentTask?.();
    return true;
  }

  cancel(taskId: string): boolean {
    const index = this.queue.findIndex((task) => task.id === taskId);
    if (index < 0) return false;
    const [discarded] = this.queue.splice(index, 1);
    if (discarded) this.releaseBusy(discarded);
    this.notify();
    if (discarded) this.asAsker.get(discarded)?.(() => this.discardListener?.(discarded));
    return true;
  }

  stopSend(sendId: string): boolean {
    if (!sendId) return false;
    const task = this.inFlight().find((one) => one.sendId === sendId);
    if (!task) {
      this.stoppedBeforeQueued.add(sendId);
      if (this.stoppedBeforeQueued.size > STOPPED_BEFORE_QUEUED_CAP) {
        const oldest = this.stoppedBeforeQueued.values().next().value;
        if (oldest !== undefined) this.stoppedBeforeQueued.delete(oldest);
      }
      return false;
    }
    return this.endTask(task);
  }

  stoppedBeforeQueue(sendId: string): boolean {
    return this.stoppedBeforeQueued.has(sendId);
  }

  forceSkipActive(taskId: string): boolean {
    if (this.activeTask?.id !== taskId || !this.skipCurrentTask) return false;
    this.skipCurrentTask();
    return true;
  }

  get size(): number {
    return this.queue.length;
  }

  inFlight(): Task[] {
    return this.activeTask ? [this.activeTask, ...this.queue] : [...this.queue];
  }

  get isRunning(): boolean {
    return this.running;
  }

  getState(): QueueState {
    const items: QueueTaskItem[] = [];
    if (this.activeTask) {
      items.push({
        id: this.activeTask.id,
        promptSummary: summarizePrompt(this.activeTask.prompt),
        status: 'running',
        stopBy: 'skip',
      });
    }
    for (const task of this.queue) {
      items.push({
        id: task.id,
        promptSummary: summarizePrompt(task.prompt),
        status: 'queued',
      });
    }
    return {
      total: items.length,
      current: this.running ? 1 : 0,
      status: this.running ? 'processing' : 'idle',
      items,
    };
  }

  private notify(): void {
    if (!this.listener) return;
    this.listener(this.getState());
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    while (this.queue.length > 0) {
      const task = this.queue.shift()!;
      const asAsker = this.asAsker.get(task) ?? (<T>(work: () => T): T => work());
      this.running = true;
      this.activeTask = task;
      this.notify();
      try {
        let hardTimeoutId!: ReturnType<typeof setTimeout>;
        const hardTimeout = new Promise<void>((_, reject) => {
          hardTimeoutId = setTimeout(
            () => reject(new TaskHardTimeoutError(task.id, this.TASK_HARD_TIMEOUT_MS / 60_000)),
            this.TASK_HARD_TIMEOUT_MS,
          );
        });
        const skipSignal = new Promise<void>((_resolve, reject) => {
          this.skipCurrentTask = () => reject(new TaskSkippedError(task.id));
        });
        let work: Promise<void>;
        try {
          work = asAsker(() => this.worker(task));
        } catch (err) {
          work = Promise.reject(err);
        }
        const release = () => this.releaseBusy(task);
        const settled = work.then(release, release);
        await Promise.race([work, hardTimeout, skipSignal]).finally(() => {
          clearTimeout(hardTimeoutId);
          this.skipCurrentTask = null;
          const fallback = setTimeout(release, this.TASK_HARD_TIMEOUT_MS);
          fallback.unref?.();
          void settled.then(() => clearTimeout(fallback));
        });
      } catch (err) {
        asAsker(() => this.onTaskError?.(task, err));
      }
      this.running = false;
      this.activeTask = null;
      this.notify();
    }
  }
}

function summarizePrompt(prompt: string): string {
  return compactPreview(prompt, 96) || '(empty prompt)';
}

interface FlowQueueSource {
  getPendingQueueItems(): QueueTaskItem[];
}

export function appQueueState(queue: Pick<QueueManager, 'getState'>, flows: FlowQueueSource | null): QueueState {
  const promptState = queue.getState();
  const flowItems = flows?.getPendingQueueItems() ?? [];
  if (flowItems.length === 0) return promptState;
  const items = [...promptState.items, ...flowItems];
  const anyRunning = items.some((item) => item.status === 'running');
  return {
    total: items.length,
    current: anyRunning ? 1 : 0,
    status: anyRunning ? 'processing' : 'idle',
    items,
  };
}
