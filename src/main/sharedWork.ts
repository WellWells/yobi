import { raceAbort } from './promiseRace';

interface Work<T> {
  result: Promise<T>;
  waiting: number;
  stop: AbortController;
}

export class SharedWork<T> {
  private readonly running = new Map<string, Work<T>>();

  async run(key: string, start: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const work = this.running.get(key) ?? this.begin(key, start);
    work.waiting++;
    try {
      return await raceAbort(work.result, signal);
    } finally {
      work.waiting--;
      if (work.waiting === 0) {
        this.forget(key, work);
        work.stop.abort();
      }
    }
  }

  private begin(key: string, start: (signal: AbortSignal) => Promise<T>): Work<T> {
    const stop = new AbortController();
    const work = { result: start(stop.signal), waiting: 0, stop };
    this.running.set(key, work);
    const forget = (): void => this.forget(key, work);
    work.result.then(forget, forget);
    return work;
  }

  private forget(key: string, work: Work<T>): void {
    if (this.running.get(key) === work) this.running.delete(key);
  }
}
