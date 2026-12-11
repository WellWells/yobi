import { AsyncLocalStorage } from 'node:async_hooks';

interface QueueMeter {
  ms: number;
}

const queueMeters = new AsyncLocalStorage<QueueMeter>();

export function meterQueueWaits<T>(meter: QueueMeter, fn: () => Promise<T>): Promise<T> {
  return queueMeters.run(meter, fn);
}

function noteQueued(since: number): void {
  const meter = queueMeters.getStore();
  if (meter) meter.ms += Math.max(0, Date.now() - since);
}

export class LaneWaitAborted extends Error {
  constructor() {
    super('aborted while waiting for the lane');
    this.name = 'LaneWaitAborted';
  }
}

export class Mutex {
  private tail: Promise<void> = Promise.resolve();
  private held = 0;

  get busy(): boolean {
    return this.held > 0;
  }

  runExclusive<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const queuedAt = Date.now();
    let started = false;
    let abandoned = false;
    const turn = (): Promise<T> => {
      if (abandoned || signal?.aborted) throw new LaneWaitAborted();
      started = true;
      noteQueued(queuedAt);
      return fn();
    };
    this.held++;
    const run = this.tail.then(turn, turn);
    this.tail = run.then(() => undefined, () => undefined);
    void this.tail.then(() => { this.held--; });
    if (!signal) return run;
    return new Promise<T>((resolve, reject) => {
      const onAbort = (): void => {
        if (started) return;
        abandoned = true;
        reject(new LaneWaitAborted());
      };
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
      run.then(
        (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
        (err: unknown) => { signal.removeEventListener('abort', onAbort); reject(err); },
      );
    });
  }
}

export class Semaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  private readonly max: number;

  constructor(max: number) {
    this.max = Math.max(1, Math.floor(max));
  }

  get busy(): boolean {
    return this.active >= this.max;
  }

  async acquire(signal?: AbortSignal, ahead = false): Promise<void> {
    if (this.active < this.max) {
      this.active++;
      return;
    }
    if (signal?.aborted) throw new Error('aborted while waiting for a slot');
    const queuedAt = Date.now();
    await new Promise<void>((resolve, reject) => {
      const onAbort = (): void => {
        const at = this.waiters.indexOf(granted);
        if (at >= 0) this.waiters.splice(at, 1);
        reject(new Error('aborted while waiting for a slot'));
      };
      const granted = (): void => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      if (ahead) this.waiters.unshift(granted);
      else this.waiters.push(granted);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    noteQueued(queuedAt);
  }

  release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.active = Math.max(0, this.active - 1);
  }

  async runExclusive<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal);
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}

export const llmLane = new Mutex();
export const clipboardLane = new Mutex();
export const pageFetchLane = new Mutex();
export const youtubeLane = new Mutex();
export const YOUTUBE_PARTITION = 'persist:youtube';
