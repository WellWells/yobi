import { t } from './i18n';

export const BOT_PACE_PAIRED_MS = 5_000;
export const BOT_PACE_PAIRED_BURST = 3;
export const BOT_PACE_UNPAIRED_MS = 10_000;
const BOT_PACE_UNPAIRED_BURST = 1;
const DONE_SLACK_MS = 2_000;
const BUSY_MAX_MS = 30 * 60_000;
const FORGET_AFTER_MS = 10 * 60_000;
const PRUNE_AT = 500;

export type BotPaceRefusal = 'tooSoon' | 'busy';

export interface BotPaceTicket {
  done: () => void;
}

export type BotPaceVerdict =
  | ({ ok: true } & BotPaceTicket)
  | { ok: false; reason: BotPaceRefusal; seconds: number; tell: boolean };

export interface BotRequestPace {
  admit: (key: string, request: { sentAt: number; paired: boolean }) => BotPaceVerdict;
  holdsTurn: (key: string) => boolean;
}

interface PaceEntry {
  tokens: number;
  filledAt: number;
  busySince?: number;
  freeSince: number;
  told: boolean;
  touchedAt: number;
}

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

export function botPaceNotice(strings: Record<string, string>, refusal: { reason: BotPaceRefusal; seconds: number }): string {
  return refusal.reason === 'busy'
    ? t(strings, 'bot.pace.busy')
    : t(strings, 'bot.pace.tooSoon', { seconds: String(refusal.seconds) });
}
