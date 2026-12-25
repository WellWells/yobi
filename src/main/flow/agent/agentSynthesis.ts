import { sendLog } from '../../helpers';
import { getProviderLabel } from '../../providers';
import { resendIfGeminiCapFell } from '../../providers/geminiPromptTooLong';
import { renderActionLines } from './actionOutcome';
import { byokBudgets, isContextOverflowError } from './agentBudgets';
import { buildFinishPrompt, buildRepairPrompt, historyThatFits, scratchFitFor, SCRATCH_TOTAL_BUDGET } from './agentPrompts';
import type { PromptFit, ScratchEntry } from './agentPrompts';
import { slotsNow } from './agentRunState';
import type { RunContext } from './agentRunState';
import { AgentRunError, validateFinalAnswer } from './agentTools';
import type { FinalAnswer } from './agentTools';
import { askJson, createProviderSession } from './structuredLlm';
import { writesAllFailed } from './writeOutcome';

const SYNTH_MIN_TIMEOUT_MS = 45_000;

async function synthesizeWithin({ run, state }: RunContext, timeoutMs: number, ceiling: number): Promise<FinalAnswer> {
  const { providerUrl, lean, history } = run;
  const assemble = (over: { history?: string; scratch?: ScratchEntry[]; fit?: PromptFit } = {}): string =>
    buildFinishPrompt({
      goal: run.promptGoal,
      scratch: over.scratch ?? state.scratch,
      lean,
      scratchSlots: slotsNow(run, state),
      totalBudget: ceiling,
      history: over.history ?? '',
      plan: state.plan,
      writesAllFailed: writesAllFailed(state.writes),
      actions: renderActionLines(run.ledger.actions, 8),
      userMemory: run.memoryForAnswer,
      ...run.chat,
      answerLanguage: run.answerLanguage,
      ...(run.readOnly ? { subagent: true } : {}),
      ...(over.fit ? { scratchFit: over.fit } : {}),
    });
  const assembleFinish = (h: string): string => assemble({ history: h });
  const fitFor = (wrap: (prompt: string) => string, h: string): PromptFit =>
    scratchFitFor(providerUrl, wrap(assemble({ history: h, scratch: [] })), ceiling);
  const finishPrompt = (): string => {
    const finishHistory = historyThatFits(assembleFinish, history, providerUrl);
    return assemble({ history: finishHistory, fit: fitFor((prompt) => prompt, finishHistory) });
  };

  const result = await resendIfGeminiCapFell(() => askJson<FinalAnswer>({
    basePrompt: finishPrompt(),
    session: lean ? createProviderSession(undefined, false, state.session.images) : state.session,
    providerUrl,
    deps: run.deps,
    timeoutMs,
    validate: validateFinalAnswer,
    buildRepair: (prevRaw, error) => {
      const wrap = (prompt: string): string => buildRepairPrompt(prevRaw, error, prompt);
      const build = (h: string): string => wrap(assemble({ history: h }));
      const h = historyThatFits(build, history, providerUrl);
      return wrap(assemble({ history: h, fit: fitFor(wrap, h) }));
    },
    signal: run.options.signal,
  }), (cap) => sendLog(`✂️ [Agent] ${getProviderLabel(providerUrl)} takes only ${cap} characters now — building the answer again`));
  if (!result.ok || !result.value) {
    throw new AgentRunError(
      result.reason ?? 'invalid_output',
      result.error ?? 'The agent could not synthesize a valid answer',
    );
  }
  return result.value;
}

export async function synthesize(ctx: RunContext, timeLeftMs: number): Promise<FinalAnswer> {
  const { lean } = ctx.run;
  const { synthScratch } = ctx.state.byok;
  const timeoutMs = Math.max(SYNTH_MIN_TIMEOUT_MS, timeLeftMs);
  try {
    return await synthesizeWithin(ctx, timeoutMs, lean ? synthScratch : SCRATCH_TOTAL_BUDGET);
  } catch (err) {
    const today = byokBudgets().synthScratch;
    if (!lean || synthScratch <= today || !isContextOverflowError(err)) throw err;
    sendLog(`📉 [Agent] synthesis did not fit the model's window at ${synthScratch} characters — asking again at ${today}`);
    return synthesizeWithin(ctx, timeoutMs, today);
  }
}
