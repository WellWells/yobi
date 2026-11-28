import { t } from '../i18n';
import type { AgentTraceEvent } from '../../shared/types';
import type { AgentProgress } from '../flow/agent/agentEngine';

/**
 * What a bot shows while an agent run works, read from the same trace the app's chat draws its
 * step rows from, so a long run can be told from a hung bot.
 *
 * The board keeps the run's steps: each one's title is the model's own `doing` (the title the
 * app shows), else the tool's display name from the progress line just before it; a helper's
 * current step rides on its `delegate` row. Who may read the titles is the caller's call: they
 * name what was read (a LINE chat's name, its days), so only a chat the asker alone reads gets
 * them (`privateRunStatus`); anywhere else gets a count (`sharedRunStatus`).
 */

export type BoardStepState = 'running' | 'done' | 'failed';

export interface BoardStep {
  /** The trace's step number: a batch's calls each have their own. */
  turn: number;
  title: string;
  state: BoardStepState;
  /** The current step of the helper this `delegate` row runs, by its own title. */
  sub?: string;
}

/** The longest title a status line keeps; the model writes short ones, a fallback can be long. */
export const STATUS_TITLE_MAX = 60;
/** Steps a private status shows; the earlier done ones fold into one count line. */
export const STATUS_VISIBLE_STEPS = 6;
/** No step began or ended for this long: the status says this one takes a while. */
export const STATUS_SLOW_STEP_MS = 60_000;

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > STATUS_TITLE_MAX ? `${flat.slice(0, STATUS_TITLE_MAX - 1)}…` : flat;
}

export interface RunProgressBoard {
  /** A trace event of the run (its own or a helper's, forwarded onto the `delegate` row). */
  trace: (event: AgentTraceEvent) => void;
  /** The progress line the app's queue shows; a tool's names the next step when the model wrote no title. */
  progress: (progress: AgentProgress, text: string) => void;
  steps: () => readonly BoardStep[];
  /** `now()` when a step last began or ended, or the run first reported; undefined before that. */
  lastActivityAt: () => number | undefined;
  /** How many steps have ended (done or failed), a helper's own calls not counted. */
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
          // A resumed step is traced again under its own number: one row, as the app keeps it.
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
        case 'helper': {
          touch();
          const step = stepAt(event.turn);
          // Only a call's start names it; its end (`status`) keeps the line until the next one.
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

/** Minutes and seconds since the request came in; whole minutes past ten, where seconds are noise. */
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
  /** `now() - when the request came in`. */
  elapsedMs: number;
  /** `now() - lastActivityAt()`, undefined before the run reported anything. */
  idleMs?: number;
}

function headerLine(timing: StatusTiming, strings: Strings): string {
  const elapsed = t(strings, 'bot.progress.elapsed', { elapsed: elapsedText(timing.elapsedMs, strings) });
  const slow = timing.idleMs !== undefined && timing.idleMs >= STATUS_SLOW_STEP_MS;
  return slow ? `⏳ ${elapsed} · ${t(strings, 'bot.progress.slowStep')}` : `⏳ ${elapsed}`;
}

/**
 * The status of something with no steps to list (a `/search`, a flow command's download or
 * preview): the clock, then its own progress line.
 */
export function lineUnderClock(line: string, timing: StatusTiming, strings: Strings): string {
  return `${headerLine(timing, strings)}\n${line}`;
}

/** The line under the steps while the model works between them. */
function idleLine(board: RunProgressBoard, strings: Strings, started: boolean): string | null {
  if (board.steps().some((step) => step.state === 'running')) return null;
  return started ? `${MARK.running} ${t(strings, 'agent.progress.thinking')}` : t(strings, 'bot.progress.queued');
}

/**
 * The status for a chat only the asker reads: the run's steps as the app lists them, the latest
 * few, the earlier ones folded into a count, and the running helper's step under its row.
 */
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

/**
 * The status for a chat other people read (a group, a 1:1 with someone else): how long and how
 * many steps, never what they were — a title can name a private chat or what it said.
 */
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

/**
 * What a new message per update says (a platform that cannot edit one): the steps that ended and
 * were not reported yet (`seen`: their step numbers; a batch's calls end in any order) and the ones
 * running now. Null = nothing ended since the last one, so nothing new to say.
 */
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

/** The current step's title, for "still working on your last message"; private chats only. */
export function currentStepTitle(board: RunProgressBoard): string | undefined {
  const running = board.steps().filter((step) => step.state === 'running').at(-1);
  return running ? (running.sub ?? running.title) : undefined;
}
