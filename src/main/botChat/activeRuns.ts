import { t } from '../i18n';
import type { BotPlatform } from '../../shared/types';
import type { AgentRunWatch } from '../chat/agentCommand';
import { currentStepTitle, elapsedText, type RunProgressBoard } from './runProgress';

/**
 * The agent run each person has going in each chat, so a message they send while it works is
 * answered at once ("still working on your last one") instead of silently waiting — or, on a
 * platform that did not hold it, starting a second run of the same request (a long run looks
 * hung, and the natural move is to send the request again).
 * Memory only: the request's words are kept to tell a resend from a new message, never logged.
 */
export interface ActiveBotRun {
  input: string;
  startedAt: number;
  board: RunProgressBoard;
  /** Only the asker reads this chat: the reply may name the step being worked on. */
  privateChat: boolean;
  /** Settles when the run is over, however it ended. */
  done: Promise<void>;
  /** When someone was last told it is still working; the next message within the gap is not answered again. */
  toldAt?: number;
}

/** A second "still working" within this gap of the last one says nothing new. */
export const BUSY_TELL_GAP_MS = 30_000;

const runs = new Map<string, ActiveBotRun>();

/** One person in one chat on one platform. */
export function botRunKey(platform: BotPlatform, chatId: string, userId: string): string {
  return `${platform}:${chatId}:${userId}`;
}

/** Registers the run for `key` (`botChatKey`); the returned function ends it. */
export function beginBotRun(key: string, run: Omit<ActiveBotRun, 'done' | 'toldAt'>): () => void {
  let settle = (): void => {};
  const done = new Promise<void>((resolve) => { settle = resolve; });
  const entry: ActiveBotRun = { ...run, done };
  runs.set(key, entry);
  return () => {
    if (runs.get(key) === entry) runs.delete(key);
    settle();
  };
}

export function activeBotRun(key: string): ActiveBotRun | undefined {
  return runs.get(key);
}

/**
 * What the run registered for `key` hears of its steps: the platform's router registers the run
 * before it starts it, and the run's wiring picks the board up here, so no platform's call
 * signature carries it.
 */
export function botRunWatch(key: string): AgentRunWatch | undefined {
  const board = runs.get(key)?.board;
  return board ? { trace: board.trace, progress: board.progress } : undefined;
}

/** The fewest letters a cut-short resend keeps to count as the request again. */
export const REPEAT_PREFIX_MIN = 4;

/** Letters and digits only, case-folded: the same words with or without a trailing "?" are the same request. */
function requestCore(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * The message adds nothing to the run already working: the same words again, a part of them, or
 * nothing but punctuation ("?", "…"). Read by structure only, never by what the words say.
 */
export function repeatsRunningRequest(text: string, run: Pick<ActiveBotRun, 'input'>): boolean {
  const core = requestCore(text);
  if (!core) return true;
  const running = requestCore(run.input);
  // A short start ("ok") is too little to say it is the same request.
  return core === running || (core.length >= REPEAT_PREFIX_MIN && running.startsWith(core));
}

/**
 * What becomes of a message sent while the run works: `repeat` = the request again, dropped;
 * `queued` = run after it; `refused` = dropped because the request pace would refuse it — the
 * sender is unpaired and holds a request still running (`BotRequestPace.holdsTurn`), and the pace
 * refuses anything they sent before it finished, so promising it a turn would be a promise never
 * kept. A run that never took a ticket (a resumed answer, a menu line) does not refuse it.
 */
export type BotBusyOutcome = 'repeat' | 'queued' | 'refused';

export function botBusyOutcome(repeat: boolean, paceRefuses: boolean): BotBusyOutcome {
  if (repeat) return 'repeat';
  return paceRefuses ? 'refused' : 'queued';
}

const BUSY_REPLY_KEY: Record<BotBusyOutcome, string> = {
  repeat: 'bot.progress.busyRepeat',
  queued: 'bot.progress.busyQueued',
  refused: 'bot.progress.busyRefused',
};

/**
 * The reply to a message sent while the run works; null = told within the last
 * `BUSY_TELL_GAP_MS`, so nothing is sent.
 */
export function botRunBusyReply(
  run: ActiveBotRun,
  outcome: BotBusyOutcome,
  strings: Record<string, string>,
  now: number = Date.now(),
): string | null {
  if (run.toldAt !== undefined && now - run.toldAt < BUSY_TELL_GAP_MS) return null;
  run.toldAt = now;
  const elapsed = t(strings, 'bot.progress.elapsed', { elapsed: elapsedText(now - run.startedAt, strings) });
  const step = run.privateChat ? currentStepTitle(run.board) : undefined;
  const where = step ? t(strings, 'bot.progress.busyAt', { elapsed, step }) : elapsed;
  return t(strings, BUSY_REPLY_KEY[outcome], { status: where });
}
