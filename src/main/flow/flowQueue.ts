import { AsyncLocalStorage } from 'node:async_hooks';
import type { QueueTaskItem } from '../../shared/types';
import { Semaphore } from './lanes';

const MAX_CONCURRENT_FLOWS = 2;

const MAX_CONCURRENT_EXTERNAL = 3;

const MAX_CONCURRENT_BUILTIN = 3;

class RunSlot {
  private held = true;
  private lent = 0;
  private done = false;
  private turn: Promise<void> = Promise.resolve();

  constructor(private readonly slots: Semaphore) {}

  async lendDuring<T>(work: () => Promise<T>): Promise<T> {
    if (this.lent++ === 0) await this.inTurn(() => this.giveBack());
    try {
      return await work();
    } finally {
      if (--this.lent === 0) await this.inTurn(() => this.takeBack());
    }
  }

  finish(): void {
    this.done = true;
    void this.inTurn(() => this.giveBack());
  }

  private inTurn(change: () => void | Promise<void>): Promise<void> {
    const next = this.turn.then(change);
    this.turn = next.catch(() => undefined);
    return next;
  }

  private giveBack(): void {
    if (!this.held) return;
    this.held = false;
    this.slots.release();
  }

  private async takeBack(): Promise<void> {
    if (this.held || this.lent > 0 || this.done) return;
    await this.slots.acquire(undefined, true);
    if (this.done) this.slots.release();
    else this.held = true;
  }
}

const currentRunSlot = new AsyncLocalStorage<RunSlot | undefined>();

export function yieldRunSlot<T>(work: () => Promise<T>): Promise<T> {
  const slot = currentRunSlot.getStore();
  return slot ? slot.lendDuring(work) : work();
}

export type QueuePool = 'shared' | 'external' | 'builtin';

export const QUEUE_CANCELLED = 'Cancelled by user';

interface PendingEntry {
  id: string;
  name: string;
  status: 'running' | 'queued';
  flowId?: string;
  agentRunId?: string;
  clientToken?: string;
  progress?: string;
  cancel: () => void;
  stop?: () => void;
}

export class FlowQueue {
  private readonly slots: Semaphore;
  private readonly externalSlots = new Semaphore(MAX_CONCURRENT_EXTERNAL);
  private readonly builtinSlots = new Semaphore(MAX_CONCURRENT_BUILTIN);
  private readonly conversations = new Map<string, { turn: Semaphore; users: number }>();
  private pending: PendingEntry[] = [];
  private cancelled = new Set<string>();
  private onChange: (() => void) | null = null;

  constructor(maxConcurrency: number = MAX_CONCURRENT_FLOWS) {
    this.slots = new Semaphore(maxConcurrency);
  }

  setOnChange(cb: () => void): void {
    this.onChange = cb;
  }

  getPendingItems(): QueueTaskItem[] {
    return this.pending.map((item) => ({
      id: item.id,
      promptSummary: item.name,
      status: item.status,
      progress: item.progress,
      agentRunId: item.agentRunId,
      clientToken: item.clientToken,
      ...(item.status === 'running' && item.stop ? { stopBy: 'cancel' as const } : {}),
    }));
  }

  setProgress(taskId: string, progress: string): void {
    const idx = this.pending.findIndex((e) => e.id === taskId);
    if (idx < 0) return;
    this.pending[idx] = { ...this.pending[idx], progress };
    this.onChange?.();
  }

  cancelQueued(taskId: string): boolean {
    const entry = this.pending.find((e) => e.id === taskId);
    if (!entry || entry.status !== 'queued' || this.cancelled.has(taskId)) return false;
    this.cancelled.add(taskId);
    this.removeEntry(taskId);
    entry.cancel();
    return true;
  }

  stop(taskId: string): boolean {
    if (this.cancelQueued(taskId)) return true;
    const entry = this.pending.find((e) => e.id === taskId);
    if (entry?.status !== 'running' || !entry.stop) return false;
    entry.stop();
    return true;
  }

  hasFlow(flowId: string): boolean {
    return this.pending.some((e) => e.flowId === flowId && !this.cancelled.has(e.id));
  }

  cancelQueuedForFlow(flowId: string): boolean {
    let cancelledAny = false;
    for (const entry of [...this.pending]) {
      if (entry.status === 'queued' && entry.flowId === flowId && !this.cancelled.has(entry.id)) {
        this.cancelled.add(entry.id);
        this.removeEntry(entry.id);
        entry.cancel();
        cancelledAny = true;
      }
    }
    if (cancelledAny) this.onChange?.();
    return cancelledAny;
  }

  enqueue<T>(
    taskId: string,
    name: string,
    run: () => Promise<T>,
    makeErrorResult: (err: unknown) => T,
    flowId?: string,
    agentRunId?: string,
    clientToken?: string,
    pool: QueuePool = 'shared',
    conversation?: string,
    stop?: () => void,
  ): Promise<T> {
    let resolveResult!: (result: T) => void;
    const resultPromise = new Promise<T>((res) => { resolveResult = res; });

    this.pending.push({
      id: taskId,
      name,
      status: 'queued',
      flowId,
      agentRunId,
      clientToken,
      cancel: () => resolveResult(makeErrorResult(new Error(QUEUE_CANCELLED))),
      stop,
    });
    this.onChange?.();

    void (async () => {
      const leaveConversation = pool === 'external' && conversation ? await this.enterConversation(conversation) : null;
      const slots = pool === 'builtin' ? this.builtinSlots : pool === 'external' ? this.externalSlots : this.slots;
      await slots.acquire();
      const slot = new RunSlot(slots);
      try {
        if (this.cancelled.has(taskId)) {
          this.cancelled.delete(taskId);
          this.removeEntry(taskId);
          resolveResult(makeErrorResult(new Error(QUEUE_CANCELLED)));
          return;
        }
        this.markRunning(taskId);
        try {
          resolveResult(await currentRunSlot.run(pool === 'external' ? undefined : slot, run));
        } catch (err) {
          resolveResult(makeErrorResult(err));
        } finally {
          this.removeEntry(taskId);
        }
      } finally {
        slot.finish();
        leaveConversation?.();
      }
    })();

    return resultPromise;
  }

  private async enterConversation(key: string): Promise<() => void> {
    let entry = this.conversations.get(key);
    if (!entry) {
      entry = { turn: new Semaphore(1), users: 0 };
      this.conversations.set(key, entry);
    }
    entry.users++;
    const held = entry;
    await held.turn.acquire();
    return () => {
      held.turn.release();
      if (--held.users === 0) this.conversations.delete(key);
    };
  }

  private markRunning(taskId: string): void {
    const idx = this.pending.findIndex((e) => e.id === taskId);
    if (idx >= 0) {
      this.pending[idx] = { ...this.pending[idx], status: 'running' };
      this.onChange?.();
    }
  }

  private removeEntry(taskId: string): void {
    const idx = this.pending.findIndex((e) => e.id === taskId);
    if (idx >= 0) {
      this.pending.splice(idx, 1);
      this.onChange?.();
    }
  }
}
