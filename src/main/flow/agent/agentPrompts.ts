import { isByokTargetUrl, type AgentChatLine, type AgentLinkedPage, type AgentReplyContext } from '../../../shared/types';
import { fenceUntrusted, sealClosingTag } from '../../../shared/promptFencing';
import { truncateByMeasure } from '../../chat/conversationContext';
import { preparePromptForProvider } from '../../providers';
import { emptyPlan, planComplete, renderPlan, PLAN_PROGRESS, PLAN_DONE_NUDGE } from './agentPlan';
import type { AgentPlan } from './agentPlan';
import {
  SCRATCH_IN_PROMPT, SCRATCH_TOTAL_BUDGET, countChars, ELLIPSIS, observationFit, scratchFitFor, calledWith,
  renderScratch, BATCH_LABEL_MAX,
} from './agentScratch';
import type { ScratchEntry, PromptFit } from './agentScratch';
import { evidenceSections, inGroup, chatSections, historySection } from './agentChatSections';
import {
  envContextLine, answerLanguageLine, siteFileRules, SITE_FILES_DELTA, SUBAGENT_ROLE, NO_WRITE_LANDED,
  MATH_RULE, heldNotice, OFFLOAD_HINT, STALL_WARNING, deliverNotice, finishHooks,
} from './agentPromptRules';
import type { HeldFinish } from './agentPromptRules';
import { buildTurnPrompt } from './agentTurnPrompt';
import type { TurnPromptOptions } from './agentTurnPrompt';

export {
  MAX_PLAN_STEPS, MAX_PLAN_STEPS_BYOK, MAX_SELF_ASSESSED_STEPS, MAX_SELF_ASSESSED_STEPS_BYOK,
  MAX_DELEGATE_BATCH_BYOK, planStepCap, selfAssessedStepCap, emptyPlan, readStepBudget, readPlanFields,
  applyPlanUpdate, planComplete, renderPlan, reestimateNotice,
} from './agentPlan';
export type { AgentPlan } from './agentPlan';
export {
  SCRATCH_IN_PROMPT, SCRATCH_IN_PROMPT_MCP_CAPPED, SCRATCH_TOTAL_BUDGET, BYOK_REBUILD_BUDGET, scratchFitFor,
  capGoalForProvider, scratchRebuildCost, SCRATCH_EMPTY, renderScratch, SYNTH_SCRATCH_BUDGET_LEAN,
} from './agentScratch';
export type { ScratchEntry, PromptFit } from './agentScratch';
export {
  formOnlyGoal, replySection, linkedPageSection, attachedFilesSection, recentChatSection, fitChatToProvider,
  fitLinkedPageToProvider, fitReplyToProvider, withheldConnectorsSection, readOnlyConnectorsSection, chatSections,
} from './agentChatSections';
export type { ChatContext } from './agentChatSections';
export {
  leanPromptFor, INSTRUCTION_EST, CHANGE_RULES_EST, envContextLine, answerLanguageLine, SITE_FILES_UNSEEN,
  siteFileRules, SITE_FILES_DELTA, SUBAGENT_ROLE, autonomyRules, USER_DATA_MARKER, PAST_CONVERSATIONS, RECAP_HOOK, MEMORY_HOOK,
  hasRecapSection, hasMemorySection, finishHooks,
} from './agentPromptRules';
export type { AutonomyTools, HeldFinish } from './agentPromptRules';
export { buildTurnPrompt, turnPromptHeads, SKILL_PAGE_HEADING } from './agentTurnPrompt';
export type { TurnPromptOptions } from './agentTurnPrompt';

const OBSERVATION_TAG = 'observation';

export interface DeltaRuleState {
  deliverable: readonly number[];
  offload: boolean;
  runtimeContext: string;
  planned: boolean;
  reestimate?: string;
}

export function deltaRuleNotices(now: DeltaRuleState, before: DeltaRuleState, native = false): string[] {
  const notices: string[] = [];
  if (now.deliverable.length > 0 && now.deliverable.join(',') !== before.deliverable.join(',')) {
    notices.push(deliverNotice(now.deliverable, native).join('\n'));
  }
  if (now.planned && !before.planned) notices.push(PLAN_PROGRESS.join('\n'));
  if (now.reestimate && !before.reestimate) notices.push(now.reestimate);
  if (now.offload) notices.push(OFFLOAD_HINT.join('\n'));
  if (now.runtimeContext && now.runtimeContext !== before.runtimeContext) {
    notices.push(evidenceSections(now.runtimeContext, '').join('\n').trim());
  }
  return notices;
}

export function buildTranscriptRepair(error: string, native = false): string {
  return [
    'Your previous response was REJECTED.',
    `Reason: ${error}`,
    '',
    native
      ? 'Act again by calling the provided functions, with that fixed.'
      : 'Output ONLY one JSON object, in one of the shapes defined in the first message — no prose, no markdown code fences.',
  ].join('\n');
}

const ANSWER_IN_FINISH = 'When you answer, the whole answer goes in the "finish" JSON\'s "content" — never as plain text — with "done": false if any part of the GOAL is not done.';

const ANSWER_IN_FINISH_NATIVE = 'When you answer, call "finish" with the whole answer in "content" and "done": false if any part of the GOAL is not done.';

const NEXT_ACTION_NATIVE = 'Decide the next action and call it — independent calls may go together in one reply.';

export function shareBudget(lengths: readonly number[], budget: number): number[] {
  const shares = lengths.map(() => 0);
  const order = lengths.map((length, index) => ({ length, index })).sort((a, b) => a.length - b.length);
  let left = Math.max(0, budget);
  order.forEach(({ length, index }, rank) => {
    shares[index] = Math.min(length, Math.floor(left / (order.length - rank)));
    left -= shares[index];
  });
  return shares;
}

export function buildDeltaPrompt(
  entries: readonly ScratchEntry[],
  lastIndex: number,
  mustFinish: boolean,
  stalled = false,
  plan: AgentPlan = emptyPlan(),
  writesAllFailed = false,
  providerUrl?: string,
  hooks = '',
  notices: readonly string[] = [],
  native = false,
): string {
  return joinDelta(buildDeltaParts(entries, lastIndex, mustFinish, stalled, plan, writesAllFailed, providerUrl, hooks, notices, native));
}

export interface DeltaParts {
  blocks: readonly string[];
  tail: string;
  errors: readonly boolean[];
}

export function joinDelta(parts: DeltaParts): string {
  return [...parts.blocks.flatMap((block) => [block, '']), parts.tail].join('\n');
}

function failedObservation(entry: ScratchEntry): boolean {
  return (entry.observation ?? '').startsWith('ERROR');
}

export function buildDeltaParts(
  entries: readonly ScratchEntry[],
  lastIndex: number,
  mustFinish: boolean,
  stalled = false,
  plan: AgentPlan = emptyPlan(),
  writesAllFailed = false,
  providerUrl?: string,
  hooks = '',
  notices: readonly string[] = [],
  native = false,
  said = '',
): DeltaParts {
  const finished = planComplete(plan);
  const answerRule = native ? ANSWER_IN_FINISH_NATIVE : ANSWER_IN_FINISH;
  const answerInFinish = hooks ? `${answerRule} ${hooks}` : answerRule;
  const siteReminder = providerUrl && siteFileRules(providerUrl).length > 0 ? ` ${SITE_FILES_DELTA}` : '';
  const firstIndex = lastIndex - entries.length + 1;
  const toolOf = (entry: ScratchEntry): string => (entry.tool === 'research' && entry.config.depth ? `${entry.tool} (${entry.config.depth})` : entry.tool);
  const heading = (entry: ScratchEntry, offset: number): string => (entries.length === 1
    ? `Observation from step ${lastIndex} — ${toolOf(entry)}:`
    : `Observation from step ${firstIndex + offset} — ${toolOf(entry)} ${calledWith(entry).slice(0, BATCH_LABEL_MAX)}:`);
  const tail = [
    ...(plan.steps.length > 0 && !mustFinish ? [...renderPlan(plan), ''] : []),
    ...(stalled && !mustFinish && !finished ? [...STALL_WARNING, ''] : []),
    ...(writesAllFailed ? [...NO_WRITE_LANDED, ''] : []),
    ...(mustFinish ? [] : notices.flatMap((notice) => [notice, ''])),
    mustFinish
      ? native
        ? `You have reached the step limit. Call "finish" now, whose "content" is your best written answer synthesized from every observation above.${hooks ? ` ${hooks}` : ''}`
        : `You have reached the step limit. Output ONLY the "finish" JSON object now, whose "content" is your best written answer synthesized from every observation above.${hooks ? ` ${hooks}` : ''}`
      : finished
        ? `${PLAN_DONE_NUDGE}\n${answerInFinish}`
        : native
          ? `${NEXT_ACTION_NATIVE} ${answerInFinish}${siteReminder}`
          : `Decide the next single action. Output ONLY one JSON object, in one of the shapes defined earlier — no prose, no markdown code fences. ${answerInFinish}${siteReminder}`,
    ...(said ? ['', said] : []),
  ].join('\n');
  const errors = entries.map(failedObservation);
  const partsOf = (observations: readonly string[]): DeltaParts => ({
    blocks: entries.map((entry, offset) => `${heading(entry, offset)}\n${fenceUntrusted(OBSERVATION_TAG, observations[offset])}`),
    tail,
    errors,
  });

  const observed = entries.map((entry) => sealClosingTag(OBSERVATION_TAG, entry.deltaObservation || entry.observation || '(empty)'));
  if (!providerUrl) return partsOf(observed);
  const fit = observationFit(providerUrl, joinDelta(partsOf(entries.map(() => ''))));
  const lengths = observed.map((text) => fit.measure(text));
  if (lengths.reduce((sum, length) => sum + length, 0) <= fit.budget) return partsOf(observed);
  const ellipsis = fit.measure(ELLIPSIS);
  const shares = shareBudget(lengths, fit.budget - ellipsis * entries.length);
  return partsOf(observed.map((text, index) => (lengths[index] <= shares[index]
    ? text
    : `${truncateByMeasure(text, Math.max(0, shares[index]), fit.measure)}${ELLIPSIS}`)));
}

export function buildHeldDelta(
  held: HeldFinish,
  plan: AgentPlan = emptyPlan(),
  writesAllFailed = false,
  hooks = '',
  notices: readonly string[] = [],
  native = false,
): string {
  return joinDelta(buildHeldDeltaParts(held, plan, writesAllFailed, hooks, notices, native));
}

export function buildHeldDeltaParts(
  held: HeldFinish,
  plan: AgentPlan = emptyPlan(),
  writesAllFailed = false,
  hooks = '',
  notices: readonly string[] = [],
  native = false,
): DeltaParts {
  return {
    blocks: [heldNotice(held).join('\n')],
    tail: [
      ...(plan.steps.length > 0 ? [...renderPlan(plan), ''] : []),
      ...(writesAllFailed ? [...NO_WRITE_LANDED, ''] : []),
      ...notices.flatMap((notice) => [notice, '']),
      native
        ? `${NEXT_ACTION_NATIVE} ${ANSWER_IN_FINISH_NATIVE}${hooks ? ` ${hooks}` : ''}`
        : `Decide the next single action. Output ONLY one JSON object, in one of the shapes defined earlier — no prose, no markdown code fences. ${ANSWER_IN_FINISH}${hooks ? ` ${hooks}` : ''}`,
    ].join('\n'),
    errors: [false],
  };
}

export interface FinishPromptOptions {
  goal: string;
  scratch: ScratchEntry[];
  lean: boolean;
  scratchSlots?: number;
  totalBudget?: number;
  scratchFit?: PromptFit;
  history?: string;
  plan?: AgentPlan;
  writesAllFailed?: boolean;
  actions?: string;
  userMemory?: string;
  replyTo?: AgentReplyContext;
  recentChat?: readonly AgentChatLine[];
  chatRecap?: boolean;
  linkedPage?: AgentLinkedPage;
  answerLanguage?: string;
  subagent?: boolean;
}

export function buildFinishPrompt(opts: FinishPromptOptions): string {
  const {
    goal, scratch, lean,
    scratchSlots = SCRATCH_IN_PROMPT, totalBudget = SCRATCH_TOTAL_BUDGET,
    history = '', plan = emptyPlan(), writesAllFailed = false, actions = '', userMemory = '', answerLanguage,
    subagent = false,
  } = opts;
  const fit = opts.scratchFit ?? { budget: totalBudget, measure: countChars };
  const insufficiency = lean
    ? [
        '- Base the answer ONLY on the observations; do not invent facts. If the observations are',
        '  insufficient, say so honestly and tell the user what to provide so YOU can finish it with your own tools.',
      ]
    : [
        '- Base the answer ONLY on the observations; do not invent facts. If the observations are',
        '  insufficient, say so honestly and tell the user what to provide so YOU can finish it with your',
        '  own tools — never recommend external apps, websites, or extensions to do what your tools already do.',
      ];
  return [
    'You are Yobi\'s agent. Below are the user\'s GOAL and the OBSERVATIONS you gathered from tools.',
    subagent ? 'Write the FINAL report, in the ANSWER LANGUAGE.' : 'Write the FINAL answer for the user, in the ANSWER LANGUAGE.',
    '',
    ...(subagent ? [...SUBAGENT_ROLE, ''] : []),
    envContextLine(),
    answerLanguageLine(answerLanguage),
    '',
    ...(userMemory.trim() ? [userMemory.trim(), ''] : []),
    'OUTPUT RULES (critical):',
    '- Output ONLY one JSON object, nothing else, no markdown code fences:',
    '  {"title": string, "content": string, "done": boolean}',
    '- "title": a short headline for the answer, in the ANSWER LANGUAGE.',
    '- "done": true only if the observations achieve the whole GOAL; if false, add "missing": what is left, in the ANSWER LANGUAGE.',
    '- "content": the written answer — analysis / recommendation / summary — SYNTHESIZED from the',
    '  observations. Prose by default, Markdown (list, table) when the answer genuinely has that',
    '  shape. It must NOT be raw data, a JSON array/object, or a bare list of links.',
    ...(lean ? [MATH_RULE] : []),
    ...(finishHooks(userMemory) ? [`- ${finishHooks(userMemory)}`] : []),
    '- Match the answer\'s LENGTH to the question asked: a simple factual one gets 1-2 sentences,',
    '  a research question gets the full write-up. Padding a short answer out is not thoroughness.',
    '- Keep the [n] source number after any fact from the web; never write page titles or URLs — the sources are listed for you.',
    '- NEVER answer about a different person, place or thing than the GOAL named, however similar the',
    '  name: if the observations turned out to be about someone else, say the subject was not found',
    '  and name who you did find instead.',
    '- Answer what the GOAL actually ASKED, in its own terms, before adding context — what someone',
    '  WANTS is not answered by a list of the topics they have discussed.',
    ...insufficiency,
    ...(writesAllFailed
      ? ['- Every write attempted in this run FAILED — nothing was changed. Say that plainly and name',
         '  what failed. Do NOT write the answer as though the change went through.']
      : []),
    ...(plan.steps.length > 0
      ? ['- Cover every item of the plan below that the observations support, and say which ones they do not.']
      : []),
    ...(actions
      ? ['- Describe every change exactly as listed under WHAT YOUR CHANGES REALLY DID, and say you read,',
         '  checked or matched something only if a step below shows it.']
      : []),
    ...historySection(history, inGroup(opts)),
    ...(actions ? ['', 'WHAT YOUR CHANGES REALLY DID:', fenceUntrusted('actions', actions)] : []),
    ...chatSections(opts),
    '',
    'GOAL:',
    goal.trim(),
    '',
    ...(plan.steps.length > 0 ? [...renderPlan(plan), ''] : []),
    renderScratch(scratch, scratchSlots, fit.budget, fit.measure),
  ].join('\n');
}

export function historyThatFits(build: (history: string) => string, history: string, providerUrl: string): string {
  if (!history || isByokTargetUrl(providerUrl)) return history;
  return preparePromptForProvider(build(history), providerUrl).truncated ? '' : history;
}

export function buildRepairPrompt(prevRaw: string, error: string, corrected: string): string {
  return [
    'Your previous response was REJECTED.',
    `Reason: ${error}`,
    '',
    'Your previous output (do not repeat its mistake):',
    prevRaw.trim().slice(0, 1_500),
    '',
    'Produce a corrected response that obeys ALL rules below:',
    '',
    corrected,
  ].join('\n');
}

export function buildActionRepair(opts: TurnPromptOptions, providerUrl: string) {
  return (prevRaw: string, error: string): string => {
    const wrap = (turn: string): string => buildRepairPrompt(prevRaw, error, turn);
    const build = (h: string): string => wrap(buildTurnPrompt({ ...opts, history: h }));
    const history = historyThatFits(build, opts.history ?? '', providerUrl);
    const scratchFit = scratchFitFor(providerUrl, wrap(buildTurnPrompt({ ...opts, scratch: [], history })));
    return wrap(buildTurnPrompt({ ...opts, history, scratchFit }));
  };
}
