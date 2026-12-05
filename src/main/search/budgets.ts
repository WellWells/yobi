import { isByokTargetUrl } from '../../shared/types';
import { charsPlusBreaks, utf8Len } from '../../shared/textBudget';
import { detectProvider, promptPolicyFor } from '../providers';

const BYOK_BUDGET_BYTES = 360_000;
export const PROMPT_OVERHEAD_BYTES = 5_500;
export const PROMPT_OVERHEAD_CPB = 5_500;
export const LEAN_PROMPT_OVERHEAD_BYTES = 3_100;
export const LEAN_PROMPT_OVERHEAD_CPB = 3_100;
const MIN_BUDGET = 4_000;

const LEAN_CAP_THRESHOLD = 20_000;

function providerCap(targetUrl: string): number {
  const caps = promptPolicyFor(detectProvider(targetUrl));
  return caps.maxCharsPlusBreaks ?? caps.maxBytes ?? 0;
}

export function isLeanPromptProvider(targetUrl: string): boolean {
  if (isByokTargetUrl(targetUrl)) return false;
  return providerCap(targetUrl) < LEAN_CAP_THRESHOLD;
}

export const UNBOUNDED = Number.MAX_SAFE_INTEGER;

export interface SynthesisBudget {
  bytes: number;
  charsPlusBreaks: number;
}

export function synthesisBudget(targetUrl: string): SynthesisBudget {
  if (isByokTargetUrl(targetUrl)) {
    return { bytes: BYOK_BUDGET_BYTES - PROMPT_OVERHEAD_BYTES, charsPlusBreaks: UNBOUNDED };
  }
  const lean = isLeanPromptProvider(targetUrl);
  const overheadBytes = lean ? LEAN_PROMPT_OVERHEAD_BYTES : PROMPT_OVERHEAD_BYTES;
  const overheadCpb = lean ? LEAN_PROMPT_OVERHEAD_CPB : PROMPT_OVERHEAD_CPB;
  const caps = promptPolicyFor(detectProvider(targetUrl));
  return {
    bytes: caps.maxBytes === null
      ? UNBOUNDED
      : Math.max(MIN_BUDGET, caps.maxBytes - overheadBytes),
    charsPlusBreaks: caps.maxCharsPlusBreaks === null
      ? UNBOUNDED
      : Math.max(MIN_BUDGET, caps.maxCharsPlusBreaks - overheadCpb),
  };
}

export function reserveForHistory(budget: SynthesisBudget, history: string): SynthesisBudget {
  if (!history) return budget;
  return {
    bytes: budget.bytes === UNBOUNDED
      ? UNBOUNDED
      : Math.max(MIN_BUDGET, budget.bytes - utf8Len(history)),
    charsPlusBreaks: budget.charsPlusBreaks === UNBOUNDED
      ? UNBOUNDED
      : Math.max(MIN_BUDGET, budget.charsPlusBreaks - charsPlusBreaks(history)),
  };
}

const QUICK_BUDGET_BYTES = 24_000;
const QUICK_BUDGET_CPB = 8_000;
const QUICK_BYOK_BUDGET_BYTES = 60_000;
const QUICK_BYOK_BUDGET_CPB = 20_000;

export function quickSynthesisBudget(targetUrl: string, history = ''): SynthesisBudget {
  const window = reserveForHistory(synthesisBudget(targetUrl), history);
  const byok = isByokTargetUrl(targetUrl);
  return {
    bytes: Math.min(window.bytes, byok ? QUICK_BYOK_BUDGET_BYTES : QUICK_BUDGET_BYTES),
    charsPlusBreaks: Math.min(window.charsPlusBreaks, byok ? QUICK_BYOK_BUDGET_CPB : QUICK_BUDGET_CPB),
  };
}

const STANDARD_WEB_BUDGET_BYTES = 90_000;
const STANDARD_WEB_BUDGET_CPB = 30_000;

export function standardWebBudget(targetUrl: string, history = ''): SynthesisBudget {
  const window = reserveForHistory(synthesisBudget(targetUrl), history);
  return {
    bytes: Math.min(window.bytes, STANDARD_WEB_BUDGET_BYTES),
    charsPlusBreaks: Math.min(window.charsPlusBreaks, STANDARD_WEB_BUDGET_CPB),
  };
}

export const MAP_DOC_INPUT_CHARS = 60_000;

const MAP_PROMPT_OVERHEAD_CPB = 1_200;
const MAP_MIN_CHUNK_CPB = 4_000;

export function mapDocInputChars(targetUrl: string): number {
  if (isByokTargetUrl(targetUrl)) return MAP_DOC_INPUT_CHARS;
  const cap = providerCap(targetUrl);
  if (cap <= 0) return MAP_DOC_INPUT_CHARS;
  return Math.max(MAP_MIN_CHUNK_CPB, cap - MAP_PROMPT_OVERHEAD_CPB);
}
