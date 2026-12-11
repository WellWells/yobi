import { Semaphore } from '../../flow/lanes';

export class SerpChallengeError extends Error {
  readonly engine: string;

  constructor(engine: string, marker: string) {
    super(`${engine} returned a verification page instead of results (${marker})`);
    this.engine = engine;
  }
}

export class SerpUnusableError extends SerpChallengeError {
  constructor(engine: string, why: string) {
    super(engine, why);
    this.message = `${engine}'s answer is unusable (${why})`;
  }
}

export class EngineBusyError extends Error {
  constructor(engine: string) {
    super(`${engine} is pacing earlier queries — skipped`);
  }
}

export interface EngineGateOptions {
  engine: string;
  concurrency: number;
  burst: number;
  refillMs: number;
  cooldownMs: number;
  maxWaitMs?: number;
  jitterMs?: number;
}

export interface EngineGate {
  run<T>(task: () => Promise<T>): Promise<T>;
  block(ms?: number): void;
  answered(): void;
}

const MAX_COOLDOWN_MS = 60 * 60_000;

export function createEngineGate(options: EngineGateOptions): EngineGate {
  const { engine, burst, refillMs, cooldownMs, maxWaitMs, jitterMs = 0 } = options;
  const lane = new Semaphore(options.concurrency);
  let tokens = burst;
  let tokensAt = 0;
  let blockedUntil = 0;
  let refusalsInARow = 0;
  let lastWait = 0;

  const throwIfBlocked = (now: number): void => {
    if (now >= blockedUntil) return;
    throw new SerpChallengeError(engine, `cooling down, ${Math.ceil((blockedUntil - now) / 1_000)} s left`);
  };

  const awaitStart = async (deadline: number): Promise<void> => {
    for (;;) {
      const now = Date.now();
      throwIfBlocked(now);
      tokens = Math.min(burst, tokens + Math.max(0, now - tokensAt) / refillMs);
      tokensAt = now;
      if (tokens >= 1) {
        tokens -= 1;
        return;
      }
      const wait = Math.ceil((1 - tokens) * refillMs + Math.random() * jitterMs);
      if (now + wait > deadline) throw new EngineBusyError(engine);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  };

  return {
    run<T>(task: () => Promise<T>): Promise<T> {
      const now = Date.now();
      throwIfBlocked(now);
      const deadline = maxWaitMs === undefined ? Number.POSITIVE_INFINITY : now + maxWaitMs;
      return lane.runExclusive(async () => {
        await awaitStart(deadline);
        return task();
      });
    },
    block(ms?: number): void {
      const now = Date.now();
      if (now < blockedUntil) {
        if (ms !== undefined) blockedUntil = Math.max(blockedUntil, now + Math.min(ms, MAX_COOLDOWN_MS));
        return;
      }
      if (now - blockedUntil > lastWait) refusalsInARow = 0;
      const wait = Math.min(ms ?? cooldownMs * 2 ** refusalsInARow, MAX_COOLDOWN_MS);
      refusalsInARow += 1;
      lastWait = wait;
      blockedUntil = now + wait;
    },
    answered(): void {
      refusalsInARow = 0;
    },
  };
}

export function retryAfterMs(header: string | undefined, now: number = Date.now()): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1_000;
  const at = Date.parse(value);
  return Number.isNaN(at) || at <= now ? undefined : at - now;
}

export function acceptLanguageFor(locale: string): string {
  const [language] = locale.split('-');
  return language && language !== locale ? `${locale},${language};q=0.9` : locale;
}
