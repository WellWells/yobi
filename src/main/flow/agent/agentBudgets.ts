import { BYOK_REBUILD_BUDGET, SCRATCH_TOTAL_BUDGET, SYNTH_SCRATCH_BUDGET_LEAN } from './agentPrompts';
import { isContextOverflowError } from '../../providers/byokCore';

export const BYOK_OBSERVATION_LIMIT = 16_000;

export const AGENT_BYOK_TOKEN_BUDGET = 400_000;
export const AGENT_BYOK_TOKEN_CEILING = 600_000;
export const SUBAGENT_BYOK_TOKEN_BUDGET = 200_000;

export const BYOK_WINDOW_SIZING_MIN_TOKENS = 128_000;
export const BYOK_WINDOW_TRANSCRIPT_SHARE = 0.25;
export const BYOK_CHARS_PER_TOKEN = 1;
export const BYOK_SCRATCH_TOTAL_MAX = 240_000;
export const BYOK_REBUILD_SHARE = 0.6;
export const BYOK_OBSERVATION_SHARE_DIVISOR = 6;
export const BYOK_OBSERVATION_LIMIT_MAX = 40_000;
export const BYOK_SYNTH_SCRATCH_RATIO = 4 / 3;
export const BYOK_SYNTH_SCRATCH_MAX = 320_000;
export const BYOK_SYNTH_WINDOW_SHARE = 0.4;
export const BYOK_SYNTH_SCRATCH_MIN = 48_000;
export const AGENT_BYOK_TOKEN_BUDGET_MAX = 1_500_000;
export const AGENT_BYOK_TOKEN_CEILING_MAX = 2_000_000;
export const SUBAGENT_BYOK_TOKEN_BUDGET_MAX = 600_000;

export interface ByokBudgets {
  scratchTotal: number;
  rebuild: number;
  observationLimit: number;
  synthScratch: number;
  tokenBudget: number;
  tokenCeiling: number;
  subagentTokenBudget: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export { isContextOverflowError } from '../../providers/byokCore';

function failureStatus(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

export function windowStepDownReason(err: unknown): 'overflow' | 'rate_limit' | null {
  if (isContextOverflowError(err)) return 'overflow';
  return failureStatus(err) === 429 ? 'rate_limit' : null;
}

export function budgetsAboveDefault(budgets: ByokBudgets): boolean {
  const today = byokBudgets();
  return budgets.scratchTotal > today.scratchTotal || budgets.observationLimit > today.observationLimit;
}

export function steppedDownBudgets(budgets: ByokBudgets): ByokBudgets {
  const today = byokBudgets();
  return {
    ...budgets,
    scratchTotal: today.scratchTotal,
    rebuild: today.rebuild,
    observationLimit: today.observationLimit,
    synthScratch: Math.min(budgets.synthScratch, today.synthScratch),
  };
}

export function windowSizesBudgets(contextTokens: number | undefined): contextTokens is number {
  return contextTokens !== undefined && Number.isFinite(contextTokens) && contextTokens >= BYOK_WINDOW_SIZING_MIN_TOKENS;
}

export function byokBudgets(contextTokens?: number): ByokBudgets {
  if (!windowSizesBudgets(contextTokens)) {
    return {
      scratchTotal: SCRATCH_TOTAL_BUDGET,
      rebuild: BYOK_REBUILD_BUDGET,
      observationLimit: BYOK_OBSERVATION_LIMIT,
      synthScratch: SYNTH_SCRATCH_BUDGET_LEAN,
      tokenBudget: AGENT_BYOK_TOKEN_BUDGET,
      tokenCeiling: AGENT_BYOK_TOKEN_CEILING,
      subagentTokenBudget: SUBAGENT_BYOK_TOKEN_BUDGET,
    };
  }
  const scratchTotal = clamp(
    Math.round(contextTokens * BYOK_WINDOW_TRANSCRIPT_SHARE * BYOK_CHARS_PER_TOKEN),
    SCRATCH_TOTAL_BUDGET,
    BYOK_SCRATCH_TOTAL_MAX,
  );
  const scale = scratchTotal / SCRATCH_TOTAL_BUDGET;
  const synthScratch = Math.max(
    BYOK_SYNTH_SCRATCH_MIN,
    Math.min(
      clamp(Math.round(scratchTotal * BYOK_SYNTH_SCRATCH_RATIO), SYNTH_SCRATCH_BUDGET_LEAN, BYOK_SYNTH_SCRATCH_MAX),
      Math.floor(contextTokens * BYOK_SYNTH_WINDOW_SHARE * BYOK_CHARS_PER_TOKEN),
    ),
  );
  return {
    scratchTotal,
    rebuild: Math.floor(scratchTotal * BYOK_REBUILD_SHARE),
    observationLimit: clamp(Math.floor(scratchTotal / BYOK_OBSERVATION_SHARE_DIVISOR), BYOK_OBSERVATION_LIMIT, BYOK_OBSERVATION_LIMIT_MAX),
    synthScratch,
    tokenBudget: clamp(Math.round(AGENT_BYOK_TOKEN_BUDGET * scale), AGENT_BYOK_TOKEN_BUDGET, AGENT_BYOK_TOKEN_BUDGET_MAX),
    tokenCeiling: clamp(Math.round(AGENT_BYOK_TOKEN_CEILING * scale), AGENT_BYOK_TOKEN_CEILING, AGENT_BYOK_TOKEN_CEILING_MAX),
    subagentTokenBudget: clamp(Math.round(SUBAGENT_BYOK_TOKEN_BUDGET * scale), SUBAGENT_BYOK_TOKEN_BUDGET, SUBAGENT_BYOK_TOKEN_BUDGET_MAX),
  };
}
