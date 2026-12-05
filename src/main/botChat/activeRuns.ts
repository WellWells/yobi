import { t } from '../i18n';
import type { BotPlatform } from '../../shared/types';
import type { AgentRunWatch } from '../chat/agentCommand';
import { currentStepTitle, elapsedText, type RunProgressBoard } from './runProgress';

export interface ActiveBotRun {
  input: string;
  startedAt: number;
  board: RunProgressBoard;
  privateChat: boolean;
  done: Promise<void>;
  toldAt?: number;
}

export const BUSY_TELL_GAP_MS = 30_000;

const runs = new Map<string, ActiveBotRun>();

export function botRunKey(platform: BotPlatform, chatId: string, userId: string): string {
  return `${platform}:${chatId}:${userId}`;
}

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

export function botRunWatch(key: string): AgentRunWatch | undefined {
  const board = runs.get(key)?.board;
  return board ? { trace: board.trace, progress: board.progress } : undefined;
}

export const REPEAT_PREFIX_MIN = 4;

function requestCore(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function repeatsRunningRequest(text: string, run: Pick<ActiveBotRun, 'input'>): boolean {
  const core = requestCore(text);
  if (!core) return true;
  const running = requestCore(run.input);
  return core === running || (core.length >= REPEAT_PREFIX_MIN && running.startsWith(core));
}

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
