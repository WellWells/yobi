import { t } from './i18n';

/**
 * How often one person may start work on a bot: an agent run, a link's flow, a flow command, a
 * picture. Two rules, both per person and platform:
 *
 * - Everyone, the owner included, draws from a bucket: a paired person holds `BOT_PACE_PAIRED_BURST`
 *   requests and gets one back every `BOT_PACE_PAIRED_MS`; anyone else holds one and gets it back
 *   after `BOT_PACE_UNPAIRED_MS`. A request with the bucket empty is not taken. The burst is what a
 *   person does on purpose — a link, then "analyze" under the bot's answer a second later — while a
 *   flood still runs dry after a few.
 * - Someone unpaired (a group's grant reaches strangers): one at a time — what they sent while
 *   their last request was still running is not taken either. Spacing alone lets a stranger who
 *   sends exactly every ten seconds keep the bot busy forever.
 *
 * Times are the message's own (Telegram `date`, LINE `timestamp`), not when it is read: a burst's
 * tail can be read long after it was sent and would all look spaced out by then. Lines sent together
 * are one request before they get here (`botChat/messageBurst.ts`).
 */
export const BOT_PACE_PAIRED_MS = 5_000;
export const BOT_PACE_PAIRED_BURST = 3;
export const BOT_PACE_UNPAIRED_MS = 10_000;
const BOT_PACE_UNPAIRED_BURST = 1;
/** Telegram's `date` is in whole seconds, and the clocks differ a little. */
const DONE_SLACK_MS = 2_000;
/** A run that never reported back does not lock its sender out for good. */
const BUSY_MAX_MS = 30 * 60_000;
const FORGET_AFTER_MS = 10 * 60_000;
const PRUNE_AT = 500;

export type BotPaceRefusal = 'tooSoon' | 'busy';

/** What a taken request holds; `done` when its work has finished (called twice = once). */
export interface BotPaceTicket {
  done: () => void;
}

/** `seconds`: how long until the next request is taken (`tooSoon`), whole seconds, at least one. */
export type BotPaceVerdict =
  | ({ ok: true } & BotPaceTicket)
  | { ok: false; reason: BotPaceRefusal; seconds: number; tell: boolean };

export interface BotRequestPace {
  /** `key` names the person on this bot; `sentAt` is the message's own time in ms. */
  admit: (key: string, request: { sentAt: number; paired: boolean }) => BotPaceVerdict;
  /**
   * An unpaired person's taken request is still running: whatever they send now is refused, even
   * once it ends (it was sent before the last one finished). A run that never took a ticket (an
   * answer to the agent's question, a menu line) leaves this false.
   */
  holdsTurn: (key: string) => boolean;
}

interface PaceEntry {
  /** Requests left in the bucket as of `filledAt` (fractions refill over time). */
  tokens: number;
  /** The latest send time the bucket was counted at; an older message refills nothing. */
  filledAt: number;
  /** Local time the unpaired person's running request started; absent = none running. */
  busySince?: number;
  /** Local time (less the slack) their last request finished: anything sent before is refused. */
  freeSince: number;
  /** Already told since the last request taken: further refusals stay silent. */
  told: boolean;
  touchedAt: number;
}

/** For a caller with no pace (a path that is never paced). */
export const UNPACED: BotPaceTicket = { done: () => {} };

function bucketOf(paired: boolean): { size: number; refillMs: number } {
  return paired
    ? { size: BOT_PACE_PAIRED_BURST, refillMs: BOT_PACE_PAIRED_MS }
    : { size: BOT_PACE_UNPAIRED_BURST, refillMs: BOT_PACE_UNPAIRED_MS };
}

export function createBotRequestPace(now: () => number = Date.now): BotRequestPace {
  const entries = new Map<string, PaceEntry>();

  const prune = (at: number): void => {
    if (entries.size < PRUNE_AT) return;
    for (const [key, entry] of entries) {
      if (entry.busySince === undefined && at - entry.touchedAt > FORGET_AFTER_MS) entries.delete(key);
    }
  };

  const refuse = (entry: PaceEntry, reason: BotPaceRefusal, seconds: number): BotPaceVerdict => {
    const tell = !entry.told;
    entry.told = true;
    return { ok: false, reason, seconds, tell };
  };

  /** Tops the bucket up to `sentAt`; a message older than the last one counted adds nothing. */
  const refill = (entry: PaceEntry, sentAt: number, bucket: { size: number; refillMs: number }): void => {
    const elapsed = Math.max(0, sentAt - entry.filledAt);
    entry.tokens = Math.min(bucket.size, entry.tokens + elapsed / bucket.refillMs);
    entry.filledAt = Math.max(entry.filledAt, sentAt);
  };

  return {
    admit: (key, { sentAt, paired }) => {
      const at = now();
      prune(at);
      const bucket = bucketOf(paired);
      const found = entries.get(key);
      const entry: PaceEntry = found ?? { tokens: bucket.size, filledAt: sentAt, freeSince: 0, told: false, touchedAt: at };
      entry.touchedAt = at;
      if (entry.busySince !== undefined && at - entry.busySince > BUSY_MAX_MS) {
        entry.busySince = undefined;
        entry.freeSince = at - DONE_SLACK_MS;
      }
      if (!found) entries.set(key, entry);
      refill(entry, sentAt, bucket);
      if (!paired && (entry.busySince !== undefined || sentAt < entry.freeSince)) {
        return refuse(entry, 'busy', bucket.refillMs / 1_000);
      }
      if (entry.tokens < 1) {
        return refuse(entry, 'tooSoon', Math.max(1, Math.ceil(((1 - entry.tokens) * bucket.refillMs) / 1_000)));
      }
      entry.tokens -= 1;
      entry.told = false;
      if (paired) return { ok: true, done: () => {} };
      entry.busySince = at;
      let finished = false;
      return {
        ok: true,
        done: () => {
          if (finished) return;
          finished = true;
          entry.busySince = undefined;
          entry.freeSince = now() - DONE_SLACK_MS;
        },
      };
    },
    holdsTurn: (key) => {
      const busySince = entries.get(key)?.busySince;
      return busySince !== undefined && now() - busySince <= BUSY_MAX_MS;
    },
  };
}

/** The one line a sender gets when a request is not taken. */
export function botPaceNotice(strings: Record<string, string>, refusal: { reason: BotPaceRefusal; seconds: number }): string {
  return refusal.reason === 'busy'
    ? t(strings, 'bot.pace.busy')
    : t(strings, 'bot.pace.tooSoon', { seconds: String(refusal.seconds) });
}
