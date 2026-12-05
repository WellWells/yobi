export class Mutex {
  private tail: Promise<void> = Promise.resolve();
  private held = 0;

  get busy(): boolean {
    return this.held > 0;
  }

  runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    this.held++;
    const run = this.tail.then(fn, fn);
    this.tail = run.then(() => undefined, () => undefined);
    void this.tail.then(() => { this.held--; });
    return run;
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
  }

  release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.active = Math.max(0, this.active - 1);
  }

  async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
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
