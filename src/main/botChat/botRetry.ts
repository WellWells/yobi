const FIRST_DELAY_MS = 2_000;
const MAX_DELAY_MS = 60_000;
const COOLDOWN_MS = 5_000;
const HELD_MS = 60_000;
const READY_WAIT_MS = 10_000;
const CONNECT_CALL_TIMEOUT_MS = 15_000;

export class BotConnectError extends Error {
  readonly fatal: boolean;

  constructor(message: string, options: { fatal?: boolean } = {}) {
    super(message);
    this.name = 'BotConnectError';
    this.fatal = options.fatal === true;
  }
}

export function isFatalConnectError(err: unknown): boolean {
  return err instanceof BotConnectError && err.fatal;
}

export async function connectWithin<T>(call: Promise<T>, timeoutMs = CONNECT_CALL_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${Math.round(timeoutMs / 1_000)} s`)), timeoutMs);
  });
  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export interface BotRetryTiming {
  firstDelayMs?: number;
  maxDelayMs?: number;
  cooldownMs?: number;
}

export interface BotRetryOptions extends BotRetryTiming {
  connect: () => Promise<void>;
  isUp: () => boolean;
}

export class BotRetry {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private current: Promise<void> | null = null;
  private failures = 0;
  private lastFailedAt = 0;
  private connectedAt = 0;

  constructor(private readonly options: BotRetryOptions) {}

  failed(): void {
    const now = Date.now();
    if (this.connectedAt > 0 && now - this.connectedAt >= HELD_MS) this.failures = 0;
    this.connectedAt = 0;
    this.lastFailedAt = now;
    const first = this.options.firstDelayMs ?? FIRST_DELAY_MS;
    const wait = Math.min(first * 2 ** this.failures, this.options.maxDelayMs ?? MAX_DELAY_MS);
    this.failures += 1;
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.attempt();
    }, wait);
    this.timer.unref?.();
  }

  connected(): void {
    this.clearTimer();
    this.connectedAt = Date.now();
  }

  stop(): void {
    this.clearTimer();
    this.failures = 0;
    this.connectedAt = 0;
  }

  track(work: Promise<void>): Promise<void> {
    const settled: Promise<void> = work.then(() => undefined, () => undefined).then(() => {
      if (this.current === settled) this.current = null;
    });
    this.current = settled;
    return work;
  }

  async ready(): Promise<void> {
    if (this.options.isUp()) return;
    if (!this.current) {
      if (!this.timer || Date.now() - this.lastFailedAt < (this.options.cooldownMs ?? COOLDOWN_MS)) return;
      void this.attempt();
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => { timer = setTimeout(resolve, READY_WAIT_MS); });
    await Promise.race([this.current ?? Promise.resolve(), waited]);
    clearTimeout(timer);
  }

  private async attempt(): Promise<void> {
    this.clearTimer();
    await this.track(this.options.connect());
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
