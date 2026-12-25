import { AGENT_NOTE_TOOL, isByokTargetUrl } from '../../../shared/types';
import { noteStepLine } from './userNotesPrompt';
import { maskSecrets } from './secretMask';
import { fenceUntrusted } from '../../../shared/promptFencing';
import { measureFor, promptCapFor, truncateByMeasure } from '../../chat/conversationContext';

export interface ScratchEntry {
  thought: string;
  tool: string;
  config: Record<string, string>;
  observation: string;
  deltaObservation?: string;
}

export const SCRATCH_IN_PROMPT = 6;
export const SCRATCH_IN_PROMPT_MCP_CAPPED = 3;
export const SCRATCH_TOTAL_BUDGET = 48_000;
export const BYOK_REBUILD_BUDGET = Math.floor(SCRATCH_TOTAL_BUDGET * 0.6);

export interface PromptFit {
  budget: number;
  measure: (text: string) => number;
}

export const countChars = (text: string): number => text.length;

export const ELLIPSIS = '…';

export const UNMEASURED_FIT: PromptFit = { budget: SCRATCH_TOTAL_BUDGET, measure: countChars };

export function observationFit(
  providerUrl: string,
  promptWithoutObservations: string,
  ceiling: number = SCRATCH_TOTAL_BUDGET,
): PromptFit {
  if (isByokTargetUrl(providerUrl)) return { budget: ceiling, measure: countChars };
  const measure = measureFor(providerUrl);
  const spent = measure(promptWithoutObservations);
  return { budget: Math.max(0, Math.min(ceiling, promptCapFor(providerUrl) - spent)), measure };
}

export function scratchFitFor(
  providerUrl: string,
  promptWithEmptyScratch: string,
  ceiling: number = SCRATCH_TOTAL_BUDGET,
): PromptFit {
  const fit = observationFit(providerUrl, promptWithEmptyScratch, ceiling);
  if (isByokTargetUrl(providerUrl) || fit.budget === 0) return fit;
  return { ...fit, budget: Math.min(ceiling, fit.budget + fit.measure(SCRATCH_EMPTY)) };
}

const MIN_SCRATCH_BUDGET = 400;

export function capGoalForProvider(providerUrl: string, goal: string, promptWithoutGoal: string): string {
  if (isByokTargetUrl(providerUrl)) return goal;
  const measure = measureFor(providerUrl);
  const room = Math.max(0, promptCapFor(providerUrl) - measure(promptWithoutGoal) - MIN_SCRATCH_BUDGET);
  if (measure(goal) <= room) return goal;
  return `${truncateByMeasure(goal, room, measure)}${ELLIPSIS}`;
}

export function scratchRebuildCost(scratch: readonly ScratchEntry[], fresh: number): number {
  const split = Math.max(0, scratch.length - fresh);
  const lines = [
    ...scratch.slice(0, split).map((entry, index) => renderScratchDigest(entry, index + 1)),
    ...scratch.slice(split).map((entry, offset) => renderScratchEntry(entry, split + offset + 1)),
  ];
  return scratchBlock(lines, scratch.length, split > 0).length;
}

function maskedArguments(raw: string): string {
  try {
    const args: unknown = JSON.parse(raw);
    const plain = JSON.stringify(args);
    const masked = maskSecrets(JSON.stringify(args, (_key, value: unknown) => (typeof value === 'string' ? maskSecrets(value, false) : value)), false);
    return masked === plain ? raw : masked;
  } catch {
    return maskSecrets(raw, false);
  }
}

export function calledWith({ tool, config }: ScratchEntry): string {
  const shown = tool.startsWith('mcp:') && config.arguments ? { ...config, arguments: maskedArguments(config.arguments) } : config;
  return JSON.stringify(shown);
}

function renderScratchEntry(entry: ScratchEntry, step: number): string {
  if (entry.tool === AGENT_NOTE_TOOL) return noteStepLine(step, entry.observation);
  return [
    `[${step}] thought: ${entry.thought}`,
    `    called: ${entry.tool} ${calledWith(entry)}`,
    `    observation: ${entry.observation || '(empty)'}`,
  ].join('\n');
}

const OBSERVATION_NO_ROOM = '(too long for this model\'s prompt — call a narrower tool)';

export const SCRATCH_EMPTY = 'STEPS TAKEN SO FAR: (none yet)';

const DIGEST_RESULT_CHARS = 300;

function renderScratchDigest(entry: ScratchEntry, step: number): string {
  if (entry.tool === AGENT_NOTE_TOOL) return noteStepLine(step, entry.observation);
  const result = (entry.observation || '(empty)').replace(/\s+/g, ' ').trim();
  const head = result.length > DIGEST_RESULT_CHARS ? `${result.slice(0, DIGEST_RESULT_CHARS)}${ELLIPSIS}` : result;
  return [
    `[${step}] called: ${entry.tool} ${calledWith(entry).slice(0, BATCH_LABEL_MAX)}`,
    `    result (condensed): ${head}`,
  ].join('\n');
}

function scratchBlock(lines: string[], total: number, condensed = false): string {
  const shown = total > lines.length ? `showing the last ${lines.length} of ${total}` : '';
  const note = condensed ? 'older steps condensed to the start of their results' : '';
  const detail = [shown, note].filter(Boolean).join('; ');
  const header = detail ? `STEPS TAKEN SO FAR (${detail}):` : 'STEPS TAKEN SO FAR:';
  return [header, fenceUntrusted('steps', lines.join('\n'))].join('\n');
}

function newestWithinBudget(
  entry: ScratchEntry,
  step: number,
  total: number,
  totalBudget: number,
  measure: (text: string) => number,
): string {
  const render = (observation: string): string => renderScratchEntry({ ...entry, observation }, step);
  const blockCost = (observation: string): number => measure(scratchBlock([render(observation)], total));

  let room = totalBudget - blockCost('') - measure(ELLIPSIS);
  while (room > 0) {
    const candidate = `${truncateByMeasure(entry.observation, room, measure)}${ELLIPSIS}`;
    const over = blockCost(candidate) - totalBudget;
    if (over <= 0) return render(candidate);
    room -= Math.max(1, over);
  }
  if (blockCost(OBSERVATION_NO_ROOM) <= totalBudget) return render(OBSERVATION_NO_ROOM);
  return blockCost('') <= totalBudget ? render('') : '';
}

export function renderScratch(
  scratch: ScratchEntry[],
  scratchSlots: number = SCRATCH_IN_PROMPT,
  totalBudget: number = SCRATCH_TOTAL_BUDGET,
  measure: (text: string) => number = countChars,
): string {
  if (scratch.length === 0) return SCRATCH_EMPTY;
  const windowed = scratch.slice(-scratchSlots);
  const firstStep = scratch.length - windowed.length + 1;

  const lines: string[] = [];
  let oldestFull = scratch.length;
  for (let index = windowed.length - 1; index >= 0; index--) {
    const line = renderScratchEntry(windowed[index], firstStep + index);
    if (measure(scratchBlock([line, ...lines], scratch.length)) > totalBudget) {
      if (lines.length === 0) {
        const newest = newestWithinBudget(windowed[index], firstStep + index, scratch.length, totalBudget, measure);
        if (!newest) return SCRATCH_EMPTY;
        lines.push(newest);
        oldestFull = scratch.length - 1;
      }
      break;
    }
    lines.unshift(line);
    oldestFull = firstStep - 1 + index;
  }

  let condensed = false;
  for (let index = oldestFull - 1; index >= 0; index--) {
    const digest = renderScratchDigest(scratch[index], index + 1);
    if (measure(scratchBlock([digest, ...lines], scratch.length, true)) > totalBudget) break;
    lines.unshift(digest);
    condensed = true;
  }

  return scratchBlock(lines, scratch.length, condensed);
}

export const BATCH_LABEL_MAX = 160;

export const SYNTH_SCRATCH_BUDGET_LEAN = 64_000;
