import type { BrowserWindow } from 'electron';
import type {
  FlowAssessResult, FlowAssessment, FlowBuildFailureReason, FlowDefinition, FlowGenerationResult, SkillInstance, TriggerType,
} from '../../shared/types';
import { DEFAULT_FLOW_PROVIDER, PROVIDER_URLS, TRIGGER_TYPES, isByokTargetUrl } from '../../shared/types';
import {
  ALWAYS_INCLUDED_SKILLS,
  MAX_ASSESS_QUESTIONS,
  REPAIR_EXCERPT_MAX_CHARS,
  buildFlowAssessPrompt,
  buildFlowAssessRepairPrompt,
  buildFlowEditPrompt,
  buildFlowEditRepairPrompt,
  buildFlowGenerationPrompt,
  buildFlowRepairPrompt,
  resolveSelectedSkills,
} from '../../shared/flowSkillSchema';
import { withHiddenTriggerFields } from '../../shared/flowExport';
import { extractJsonFromLlmResponse, validateFlowCandidate } from '../../shared/flowValidation';
import { getProviderLabel, preparePromptForProvider, promptOverflow, runAutomation } from '../providers';
import { runByokCompletion } from '../providers/byokClient';
import { sendLog } from '../helpers';
import { WORKER_WINDOW_UNAVAILABLE, workerWindowUnavailable } from '../workerWindowError';
import { llmLane } from './lanes';
import { fitRepairExcerpt } from './flowBuildBudget';
import type { RepairPromptBuilder } from './flowBuildBudget';
import { flowRequestTooLong, revisionTooLong } from './flowBuildTooLong';
import type { FlowExecutorDeps } from './types';
import { carryRenamedOutputKeys } from '../../shared/flowOutputRename';

const DEFAULT_GENERATION_TIMEOUT_MS = 120_000;

export const MAX_ATTEMPTS = 3;

const FALLBACK_PROVIDER_URL = PROVIDER_URLS[DEFAULT_FLOW_PROVIDER];

export interface FlowPhaseOptions {
  providerUrl?: string;
  onProvider?: (resolvedUrl: string) => void;
  onAttempt?: (attempt: number, lastError?: string) => void;
}

export interface FlowGenerationOptions extends FlowPhaseOptions {
  preselected: readonly string[];
  triggerHint: TriggerType;
}

function pickProvider(prompt: string, preferred: string | undefined): { url: string; overChars?: number } {
  const candidate = preferred?.trim() ? preferred : FALLBACK_PROVIDER_URL;
  if (isByokTargetUrl(candidate)) return { url: candidate };

  if (!preparePromptForProvider(prompt, candidate).truncated) return { url: candidate };

  const fallback = preparePromptForProvider(prompt, FALLBACK_PROVIDER_URL);
  if (!fallback.truncated) {
    sendLog(`↩️ [Flow] ${getProviderLabel(candidate)} cannot hold the prompt — generating with ${getProviderLabel(FALLBACK_PROVIDER_URL)}`);
    return { url: FALLBACK_PROVIDER_URL };
  }
  const overChars = Math.min(promptOverflow(prompt, candidate), promptOverflow(prompt, FALLBACK_PROVIDER_URL));
  return { url: FALLBACK_PROVIDER_URL, overChars };
}

export function flowPromptOverflow(prompt: string, providerUrl: string | undefined): number | null {
  return pickProvider(prompt, providerUrl).overChars ?? null;
}

function pickRepairProvider(build: RepairPromptBuilder, preferred: string | undefined): { url: string; prompt: string } | null {
  const full = build(REPAIR_EXCERPT_MAX_CHARS);
  const picked = pickProvider(full, preferred);
  if (picked.overChars === undefined) return { url: picked.url, prompt: full };
  const candidate = preferred?.trim() ? preferred : FALLBACK_PROVIDER_URL;
  for (const url of new Set([candidate, FALLBACK_PROVIDER_URL])) {
    const excerptMax = fitRepairExcerpt(build, url);
    if (excerptMax === null) continue;
    sendLog(`✂️ [Flow] Quoting ${excerptMax} chars of the rejected reply so the retry fits ${getProviderLabel(url)}`);
    return { url, prompt: build(excerptMax) };
  }
  return null;
}

async function resolveWorker(deps: FlowExecutorDeps): Promise<BrowserWindow | null> {
  const existing = deps.getWorkerWin();
  if (existing && !existing.isDestroyed()) return existing;
  return deps.ensureWorkerWin ? deps.ensureWorkerWin() : null;
}

async function ensureProviderReady(providerUrl: string, deps: FlowExecutorDeps): Promise<string | null> {
  if (isByokTargetUrl(providerUrl)) return null;
  const worker = await resolveWorker(deps);
  return worker && !worker.isDestroyed() ? null : WORKER_WINDOW_UNAVAILABLE;
}

async function askProvider(
  prompt: string,
  providerUrl: string,
  deps: FlowExecutorDeps,
  timeoutMs: number,
): Promise<string> {
  if (isByokTargetUrl(providerUrl)) {
    const { response } = await runByokCompletion(providerUrl, prompt, timeoutMs);
    return response;
  }
  return llmLane.runExclusive(async () => {
    const prepared = preparePromptForProvider(prompt, providerUrl, { refuseCut: true });
    const win = deps.ensureWorkerWin ? await deps.ensureWorkerWin() : deps.getWorkerWin();
    if (!win || win.isDestroyed()) throw workerWindowUnavailable();
    const result = await runAutomation(win, prepared.prompt, timeoutMs, providerUrl);
    return result.response;
  });
}

const VERDICTS = new Set<FlowAssessment['verdict']>(['full', 'partial', 'none']);
const TRIGGERS = new Set<TriggerType>(TRIGGER_TYPES);

function readStringArray(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .map((entry) => entry.trim())
    .slice(0, limit);
}

export function validateAssessment(json: unknown): FlowAssessResult {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'The assessment must be a single JSON object' };
  }
  const obj = json as Record<string, unknown>;
  const requested = readStringArray(obj.skills, 40);
  if (requested.length === 0) {
    return { ok: false, error: 'The assessment needs a non-empty "skills" array' };
  }
  const skills = resolveSelectedSkills(requested);
  if (!skills.some((type) => !ALWAYS_INCLUDED_SKILLS.includes(type))) {
    return { ok: false, error: 'None of the named skills exist' };
  }
  const verdictRaw = typeof obj.verdict === 'string' ? obj.verdict.trim().toLowerCase() : '';
  const verdict = VERDICTS.has(verdictRaw as FlowAssessment['verdict'])
    ? (verdictRaw as FlowAssessment['verdict'])
    : 'partial';
  const triggerRaw = typeof obj.trigger === 'string' ? obj.trigger.trim().toLowerCase() : '';
  const trigger = TRIGGERS.has(triggerRaw as TriggerType) ? (triggerRaw as TriggerType) : 'manual';
  return {
    ok: true,
    assessment: {
      skills,
      trigger,
      outline: readStringArray(obj.outline, 10),
      gaps: readStringArray(obj.gaps, 6),
      questions: readStringArray(obj.questions, MAX_ASSESS_QUESTIONS),
      verdict,
    },
  };
}

export async function assessFlowSupport(
  goal: string,
  deps: FlowExecutorDeps,
  options: FlowPhaseOptions = {},
): Promise<FlowAssessResult> {
  const trimmed = goal.trim();
  if (!trimmed) return { ok: false, error: 'Empty description' };

  const asked = await askUntilValid(
    {
      first: () => buildFlowAssessPrompt(trimmed),
      repair: (response, error, excerptMax) => buildFlowAssessRepairPrompt(trimmed, response, error, excerptMax),
    },
    deps,
    options,
    {
      name: 'Assessment',
      start: (provider) => `🔎 [Flow] Assessing skill coverage via ${provider}…`,
      validate: (json) => {
        const result = validateAssessment(json);
        return result.ok
          ? { ok: true, value: result.assessment, summary: `${result.assessment.verdict}, ${result.assessment.skills.length} skills` }
          : result;
      },
    },
  );
  return asked.ok ? { ok: true, assessment: asked.value } : asked;
}

function judgeFlow(
  prepare: (json: unknown) => unknown = (json) => json,
  saved: readonly SkillInstance[] = [],
): AttemptPhase<FlowDefinition>['validate'] {
  return (json) => {
    if (json === null) return { ok: false, error: 'No JSON found in the AI response' };
    const validation = validateFlowCandidate(prepare(json), saved);
    return validation.ok
      ? { ok: true, value: validation.flow, summary: `"${validation.flow.name}" (${validation.flow.steps.length} steps)` }
      : validation;
  };
}

export async function generateFlowDefinition(
  description: string,
  deps: FlowExecutorDeps,
  options: FlowGenerationOptions,
): Promise<FlowGenerationResult> {
  const trimmed = description.trim();
  if (!trimmed) return { ok: false, error: 'Empty description' };

  const skills = [...options.preselected];
  const { triggerHint } = options;

  const compiled = await askUntilValid(
    {
      first: () => buildFlowGenerationPrompt(trimmed, skills, triggerHint),
      repair: (response, error, excerptMax) => buildFlowRepairPrompt(trimmed, skills, response, error, triggerHint, excerptMax),
    },
    deps,
    options,
    {
      name: 'Generation',
      start: (provider) => `🤖 [Flow] Generating flow via ${provider} (${skills.length} skills disclosed)…`,
      validate: judgeFlow(),
    },
  );
  return compiled.ok ? { ok: true, flow: compiled.value } : compiled;
}

export type FlowRevisionResult =
  | {
    ok: true;
    flow: FlowDefinition;
    stepIds: Array<string | undefined>;
  }
  | { ok: false; error: string; reason?: FlowBuildFailureReason };

function unwrapCandidate(json: unknown): Record<string, unknown> | null {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const obj = json as Record<string, unknown>;
  return obj.flow && typeof obj.flow === 'object' && !Array.isArray(obj.flow) ? obj.flow as Record<string, unknown> : obj;
}

export async function reviseFlowDefinition(
  flow: FlowDefinition,
  change: string,
  skills: readonly string[],
  deps: FlowExecutorDeps,
  options: FlowPhaseOptions = {},
): Promise<FlowRevisionResult> {
  if (!change.trim()) return { ok: false, error: 'Empty change request' };
  let stepIds: Array<string | undefined> = [];
  const compiled = await askUntilValid(
    {
      first: () => buildFlowEditPrompt(flow, change, skills),
      repair: (response, error, excerptMax) => buildFlowEditRepairPrompt(flow, change, skills, response, error, excerptMax),
    },
    deps,
    options,
    {
      name: 'Revision',
      start: (provider) => `🤖 [Flow] Revising flow via ${provider} (${skills.length} skills disclosed)…`,
      tooLong: (overChars) => revisionTooLong(overChars, change),
      validate: judgeFlow((json) => {
        const inner = unwrapCandidate(json);
        if (!inner) return json;
        stepIds = Array.isArray(inner.steps)
          ? inner.steps.map((step) => {
            const id = (step as Record<string, unknown> | null)?.id;
            return typeof id === 'string' && id.trim() ? id.trim() : undefined;
          })
          : [];
        const [trigger, ...extraTriggers] = withHiddenTriggerFields(
          [inner.trigger, ...(Array.isArray(inner.extraTriggers) ? inner.extraTriggers : [])],
          [flow.trigger, ...(flow.extraTriggers ?? [])],
        );
        const whole = { ...inner, trigger, extraTriggers };
        const carried = Array.isArray(inner.steps) ? { ...whole, steps: carryRenamedOutputKeys(flow.steps, inner.steps) } : whole;
        return flow.variables?.length ? { ...carried, variables: flow.variables } : carried;
      }, flow.steps),
    },
  );
  return compiled.ok ? { ok: true, flow: compiled.value, stepIds } : compiled;
}

interface AttemptPhase<T> {
  name: string;
  start: (provider: string) => string;
  validate: (json: unknown) => { ok: true; value: T; summary: string } | { ok: false; error: string };
  tooLong?: (overChars: number) => string;
}

type AttemptResult<T> = { ok: true; value: T } | { ok: false; error: string; reason?: FlowBuildFailureReason };

interface AttemptPrompts {
  first: () => string;
  repair: (lastResponse: string, lastError: string, excerptMax: number) => string;
}

async function askUntilValid<T>(
  prompts: AttemptPrompts,
  deps: FlowExecutorDeps,
  options: FlowPhaseOptions,
  phase: AttemptPhase<T>,
): Promise<AttemptResult<T>> {
  const timeoutMs = deps.getResponseTimeoutMs?.() ?? DEFAULT_GENERATION_TIMEOUT_MS;
  let lastError = '';
  let lastResponse = '';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let picked: { url: string; prompt: string };
    if (attempt === 1) {
      const first = prompts.first();
      const chosen = pickProvider(first, options.providerUrl);
      if (chosen.overChars !== undefined) {
        const error = (phase.tooLong ?? flowRequestTooLong)(chosen.overChars);
        sendLog(`❌ [Flow] ${error}`);
        return { ok: false, error };
      }
      picked = { url: chosen.url, prompt: first };
    } else {
      const repair = pickRepairProvider((excerptMax) => prompts.repair(lastResponse, lastError, excerptMax), options.providerUrl);
      if (!repair) {
        sendLog(`⚠️ [Flow] Repair prompt exceeds the input limit even without the rejected reply — skipping the retry`);
        return { ok: false, error: lastError, reason: 'invalid_output' };
      }
      picked = repair;
    }
    const notReady = await ensureProviderReady(picked.url, deps);
    if (notReady) return { ok: false, error: notReady };

    if (attempt === 1) options.onProvider?.(picked.url);
    options.onAttempt?.(attempt, attempt > 1 ? lastError : undefined);
    sendLog(attempt === 1
      ? phase.start(getProviderLabel(picked.url))
      : `🔁 [Flow] ${phase.name} attempt ${attempt}/${MAX_ATTEMPTS} — asking ${getProviderLabel(picked.url)} to fix: ${lastError}`);

    try {
      lastResponse = await askProvider(picked.prompt, picked.url, deps, timeoutMs);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sendLog(`❌ [Flow] ${phase.name} request failed: ${message}`);
      return { ok: false, error: message };
    }

    const verdict = phase.validate(extractJsonFromLlmResponse(lastResponse));
    if (verdict.ok) {
      const suffix = attempt > 1 ? ` (attempt ${attempt})` : '';
      sendLog(`✅ [Flow] ${phase.name}: ${verdict.summary}${suffix}`);
      return { ok: true, value: verdict.value };
    }

    lastError = verdict.error;
    const willRetry = attempt < MAX_ATTEMPTS;
    sendLog(`❌ [Flow] ${phase.name} rejected: ${lastError}${willRetry ? ' — asking again' : ` (gave up after ${MAX_ATTEMPTS} attempts)`}`);
  }

  return { ok: false, error: lastError, reason: 'invalid_output' };
}
