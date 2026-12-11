import { t } from '../i18n';
import type { AgentTraceEvent } from '../../shared/types';
import type { AgentProgress } from '../flow/agent/agentEngine';

export type BoardStepState = 'running' | 'done' | 'failed';

export interface BoardStep {
  turn: number;
  title: string;
  state: BoardStepState;
  sub?: string;
}

export const STATUS_TITLE_MAX = 60;
export const STATUS_VISIBLE_STEPS = 6;
export const STATUS_SLOW_STEP_MS = 60_000;

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > STATUS_TITLE_MAX ? `${flat.slice(0, STATUS_TITLE_MAX - 1)}…` : flat;
}

export interface RunProgressBoard {
  trace: (event: AgentTraceEvent) => void;
  progress: (progress: AgentProgress, text: string) => void;
  steps: () => readonly BoardStep[];
  lastActivityAt: () => number | undefined;
  finished: () => number;
}

export function createRunProgressBoard(now: () => number = Date.now): RunProgressBoard {
  const steps: BoardStep[] = [];
  let label: string | undefined;
  let activeAt: number | undefined;

  const touch = (): void => { activeAt = now(); };
  const stepAt = (turn: number): BoardStep | undefined => steps.find((step) => step.turn === turn);

  return {
    trace(event) {
      switch (event.kind) {
        case 'tool': {
          const title = clip(event.doing ?? '') || label || '';
          label = undefined;
          touch();
          const known = stepAt(event.turn);
          if (known) {
            known.state = 'running';
            if (title) known.title = title;
            return;
          }
          if (title) steps.push({ turn: event.turn, title, state: 'running' });
          return;
        }
        case 'observation': {
          touch();
          const step = stepAt(event.turn);
          if (!step) return;
          step.state = event.status === 'ok' ? 'done' : 'failed';
          delete step.sub;
          return;
        }
        case 'subagent': {
          touch();
          const step = stepAt(event.turn);
          if (!step || event.step.status) return;
          const sub = clip(event.step.doing ?? '');
          if (sub) step.sub = sub;
          return;
        }
        case 'thinking':
          touch();
          return;
        default:
      }
    },
    progress(progress, text) {
      if (activeAt === undefined) touch();
      if (progress.stage === 'tool') label = clip(text);
    },
    steps: () => steps,
    lastActivityAt: () => activeAt,
    finished: () => steps.filter((step) => step.state !== 'running').length,
  };
}

type Strings = Record<string, string>;

export function elapsedText(ms: number, strings: Strings): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return t(strings, 'bot.progress.seconds', { seconds: String(seconds) });
  if (minutes >= 10 || seconds === 0) return t(strings, 'bot.progress.minutes', { minutes: String(minutes) });
  return t(strings, 'bot.progress.minutesSeconds', { minutes: String(minutes), seconds: String(seconds) });
}

const MARK: Record<BoardStepState, string> = { done: '✓', failed: '✕', running: '▸' };

interface StatusTiming {
  elapsedMs: number;
  idleMs?: number;
}

function headerLine(timing: StatusTiming, strings: Strings): string {
  const elapsed = t(strings, 'bot.progress.elapsed', { elapsed: elapsedText(timing.elapsedMs, strings) });
  const slow = timing.idleMs !== undefined && timing.idleMs >= STATUS_SLOW_STEP_MS;
  return slow ? `⏳ ${elapsed} · ${t(strings, 'bot.progress.slowStep')}` : `⏳ ${elapsed}`;
}

export function lineUnderClock(line: string, timing: StatusTiming, strings: Strings): string {
  return `${headerLine(timing, strings)}\n${line}`;
}

function idleLine(board: RunProgressBoard, strings: Strings, started: boolean): string | null {
  if (board.steps().some((step) => step.state === 'running')) return null;
  return started ? `${MARK.running} ${t(strings, 'agent.progress.thinking')}` : t(strings, 'bot.progress.queued');
}

export function privateRunStatus(board: RunProgressBoard, timing: StatusTiming, strings: Strings): string {
  const steps = board.steps();
  const shown = steps.slice(-STATUS_VISIBLE_STEPS);
  const folded = steps.length - shown.length;
  const lines = [headerLine(timing, strings)];
  if (folded > 0) lines.push(t(strings, 'bot.progress.earlier', { count: String(folded) }));
  for (const step of shown) {
    lines.push(`${MARK[step.state]} ${step.title}`);
    if (step.state === 'running' && step.sub) lines.push(`   └ ${step.sub}`);
  }
  const idle = idleLine(board, strings, board.lastActivityAt() !== undefined);
  if (idle) lines.push(idle);
  return lines.join('\n');
}

export function sharedRunStatus(board: RunProgressBoard, timing: StatusTiming, strings: Strings): string {
  const lines = [headerLine(timing, strings)];
  if (board.lastActivityAt() === undefined) {
    lines.push(t(strings, 'bot.progress.queued'));
    return lines.join('\n');
  }
  const finished = board.finished();
  lines.push(finished > 0
    ? t(strings, 'bot.progress.workingCount', { count: String(finished) })
    : t(strings, 'bot.progress.working'));
  return lines.join('\n');
}

export function newStepsStatus(
  board: RunProgressBoard,
  seen: ReadonlySet<number>,
  timing: StatusTiming,
  strings: Strings,
): { text: string; seen: Set<number> } | null {
  const steps = board.steps();
  const fresh = steps.filter((step) => step.state !== 'running' && !seen.has(step.turn));
  if (fresh.length === 0) return null;
  const lines = [headerLine(timing, strings)];
  for (const step of fresh) lines.push(`${MARK[step.state]} ${step.title}`);
  for (const step of steps.filter((each) => each.state === 'running')) {
    lines.push(`${MARK.running} ${step.title}`);
    if (step.sub) lines.push(`   └ ${step.sub}`);
  }
  return { text: lines.join('\n'), seen: new Set([...seen, ...fresh.map((step) => step.turn)]) };
}

export function currentStepTitle(board: RunProgressBoard): string | undefined {
  const running = board.steps().filter((step) => step.state === 'running').at(-1);
  return running ? (running.sub ?? running.title) : undefined;
}
