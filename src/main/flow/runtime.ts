import type {
  FlowExecutionLog, FlowStepNote, FlowStepProgress, FlowStepRead, SkillInstance, SkillType,
} from '../../shared/types';
import type { FlowExecutorDeps, LogCallback } from './types';
import { FlowUserError } from './userError';
import { findMatchingMarker } from '../../shared/flowBlockStructure';
import { raceAbort } from '../promiseRace';
import { automationHardTimeoutMs } from '../providers/automationExecutor';
import { ifOperatorOf, plainNumber } from '../../shared/ifCondition';
import { paramOf, readInteger } from '../../shared/actions';
import { isRecordingFile } from '../../shared/attachmentFormats';
import { DEFAULT_STEP_TIMEOUT_MS } from '../../shared/flowStepTimeout';

export const BROWSER_STEP_TIMEOUT_MS = 300_000;
const DEFAULT_LLM_TIMEOUT_MS = 120_000;
export const YTDL_STEP_TIMEOUT_MS = 1_800_000;

function normalizeTimeoutMs(value: number | undefined, fallbackMs: number): number {
  if (typeof value !== 'number' || Number.isNaN(value) || value <= 0) return fallbackMs;
  return Math.max(1_000, Math.trunc(value));
}

export function resolveDelayMs(config: Record<string, string> | undefined): number {
  return readInteger(paramOf('delay', 'delayMs'), config?.delayMs).value;
}

export function llmIdleTimeoutMs(deps: FlowExecutorDeps): number {
  return normalizeTimeoutMs(deps.getResponseTimeoutMs?.(), DEFAULT_LLM_TIMEOUT_MS);
}

export function resolveStepTimeoutMs(
  type: SkillType,
  deps: FlowExecutorDeps,
  config?: Record<string, string>,
): number {
  if (type === 'llm') {
    return automationHardTimeoutMs(llmIdleTimeoutMs(deps));
  }
  if (type === 'delay') {
    return resolveDelayMs(config) + 10_000;
  }
  if (type === 'youtube_download' || type === 'x_media' || type === 'sticker_store') return YTDL_STEP_TIMEOUT_MS;
  if ((type === 'bot' || type === 'line_send') && (config?.attachment ?? '').trim()) return YTDL_STEP_TIMEOUT_MS;
  if (type === 'file_read' && isRecordingFile(config?.path)) return YTDL_STEP_TIMEOUT_MS;
  if (type === 'line_send') return BROWSER_STEP_TIMEOUT_MS;
  if (type === 'browser' || type === 'rss' || type === 'scraper' || type === 'research' || type === 'gmap_reviews' || type === 'youtube' || type === 'youtube_subs' || type === 'youtube_info' || type === 'x_posts' || type === 'ptt_board' || type === 'x_thread' || type === 'x_trends' || type === 'browser_js' || type === 'file_download' || type === 'share'
    || type === 'mcp') {
    return BROWSER_STEP_TIMEOUT_MS;
  }
  return DEFAULT_STEP_TIMEOUT_MS;
}

export class FlowAbortError extends Error {
  constructor() {
    super('Aborted by user');
    this.name = 'FlowAbortError';
  }
}

export function withStepTimeout<T>(
  work: Promise<T>,
  timeoutMs: number,
  stepType: SkillType,
  onInterrupt?: () => void,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      try { onInterrupt?.(); } catch {}
      work.then(undefined, () => {});
      reject(new FlowAbortError());
      return;
    }

    const timer = setTimeout(() => {
      try { onInterrupt?.(); } catch {}
      cleanupAbort();
      const seconds = String(Math.ceil(timeoutMs / 1_000));
      reject(new FlowUserError(
        'flow.error.stepTimeout',
        { seconds },
        `${stepType} step timed out after ${seconds} seconds`,
      ));
    }, timeoutMs);

    const onAbort = (): void => {
      clearTimeout(timer);
      try { onInterrupt?.(); } catch {}
      reject(new FlowAbortError());
    };
    const cleanupAbort = (): void => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });

    work.then(
      (value) => {
        clearTimeout(timer);
        cleanupAbort();
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        cleanupAbort();
        reject(error);
      },
    );
  });
}

export function withAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  return raceAbort(work, signal, () => new FlowAbortError());
}

export function emitLog(
  onLog: LogCallback | undefined,
  flowId: string,
  stepId: string,
  stepIndex: number,
  status: FlowExecutionLog['status'],
  output?: string,
  error?: string,
  displayError?: string,
): void {
  onLog?.({
    flowId,
    stepId,
    stepIndex,
    status,
    output,
    error,
    ...(displayError ? { displayError } : {}),
    timestamp: new Date().toISOString(),
  });
}

export function emitProgress(
  onLog: LogCallback | undefined,
  flowId: string,
  stepId: string,
  stepIndex: number,
  progress: FlowStepProgress,
): void {
  onLog?.({ flowId, stepId, stepIndex, status: 'running', progress, timestamp: new Date().toISOString() });
}

export function emitDone(
  onLog: LogCallback | undefined,
  flowId: string,
  stepId: string,
  stepIndex: number,
  output: string,
  read: FlowStepRead | undefined,
): void {
  onLog?.({
    flowId,
    stepId,
    stepIndex,
    status: 'completed',
    output,
    ...(read ? { read } : {}),
    timestamp: new Date().toISOString(),
  });
}

export function emitSkipNote(
  onLog: LogCallback | undefined,
  flowId: string,
  stepId: string,
  stepIndex: number,
  note: FlowStepNote,
): void {
  onLog?.({
    flowId,
    stepId,
    stepIndex,
    status: 'skipped',
    note,
    timestamp: new Date().toISOString(),
  });
}

export class StopFlowSignal extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'StopFlowSignal';
  }
}

export function execStop(config: Record<string, string>): string {
  const value = (config.value ?? '').trim();
  if (value === '' || value === '[]') {
    throw new StopFlowSignal(`Stop condition met: value is ${value === '' ? 'empty' : '[]'}`);
  }
  return value;
}

export class BreakLoopSignal extends Error {
  constructor() {
    super('Break from loop');
    this.name = 'BreakLoopSignal';
  }
}

export class ContinueLoopSignal extends Error {
  constructor() {
    super('Continue to next loop item');
    this.name = 'ContinueLoopSignal';
  }
}

export function execBreak(): string {
  throw new BreakLoopSignal();
}

export function execContinue(): string {
  throw new ContinueLoopSignal();
}

export function findBlockEndIndex(steps: SkillInstance[], startIdx: number): number {
  const end = findMatchingMarker(steps, startIdx);
  return end < 0 ? steps.length : end;
}

function isTruthyValue(value: string): boolean {
  const v = value.trim();
  return v !== '' && v !== '0' && v.toLowerCase() !== 'false';
}

function compareNumbers(left: string, right: string): number {
  return (plainNumber(left) ?? Number.NaN) - (plainNumber(right) ?? Number.NaN);
}

export function execIf(config: Record<string, string>): string {
  const left = (config.left ?? '').trim();
  const right = (config.right ?? '').trim();
  let result: boolean;
  switch (ifOperatorOf(config.operator)) {
    case 'is_true':
      result = isTruthyValue(left);
      break;
    case 'is_false':
      result = !isTruthyValue(left);
      break;
    case 'equals':
      result = left === right;
      break;
    case 'not_equals':
      result = left !== right;
      break;
    case 'greater_than':
      result = compareNumbers(left, right) > 0;
      break;
    case 'at_least':
      result = compareNumbers(left, right) >= 0;
      break;
    case 'less_than':
      result = compareNumbers(left, right) < 0;
      break;
    case 'at_most':
      result = compareNumbers(left, right) <= 0;
      break;
    case 'contains':
      result = right !== '' && left.includes(right);
      break;
    case 'is_empty':
      result = left === '';
      break;
  }
  return result ? 'true' : 'false';
}
