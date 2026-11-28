/**
 * Trying again for a bot that could not connect, shared by every platform: after a failure worth
 * retrying it waits 2 s, then twice as long each time up to a minute, until the bot connects, is
 * switched off, or fails in a way no retry helps. A flow with something to send asks for an attempt
 * at once (`ready`). One attempt runs at a time however many ask, and none right after a failed
 * one, so a network that stays down costs one small request a minute.
 */

const FIRST_DELAY_MS = 2_000;
const MAX_DELAY_MS = 60_000;
const COOLDOWN_MS = 5_000;
/** A connection that held this long is a good one: the next failure starts at the first delay. */
const HELD_MS = 60_000;
/** How long a send waits for the bot to come up. */
const READY_WAIT_MS = 10_000;
/** How long the first call of a connection may take. */
const CONNECT_CALL_TIMEOUT_MS = 15_000;

/** A failure whose message is already the user's words; `fatal` = no retry helps (a wrong token, a missing part). */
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

/** The call's result, or an error once it took too long; a late result is dropped. */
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
  /** No attempt on a send's behalf this soon after a failed one. */
  cooldownMs?: number;
}

export interface BotRetryOptions extends BotRetryTiming {
  /** One attempt. It reports how it went with `connected`, `failed` or `stop`, and never throws. */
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

  /** The attempt failed in a way worth retrying: the next one is set. */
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

  /** Switched off, or down for good: nothing more is tried until the settings change. */
  stop(): void {
    this.clearTimer();
    this.failures = 0;
    this.connectedAt = 0;
  }

  /** An attempt under way, whoever began it: what a send meanwhile waits for. */
  track(work: Promise<void>): Promise<void> {
    const settled: Promise<void> = work.then(() => undefined, () => undefined).then(() => {
      if (this.current === settled) this.current = null;
    });
    this.current = settled;
    return work;
  }

  /** Before a send: a bot that is down but retrying gets its attempt now, waited for briefly. */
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
