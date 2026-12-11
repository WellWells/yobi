import { config as appConfig } from '../../config';
import { languageForLocale } from '../../../shared/localeLanguage';
import { isByokTargetUrl } from '../../../shared/types';
import { listFlowSkills } from '../../agentSkills/skillStore';
import type { AgentSkillEntry } from '../../agentSkills/skillStore';
import { getLangCache, t } from '../../i18n';
import { withPublicWebOnly } from '../../net/publicWebScope';
import { getProviderLabel } from '../../providers';
import { byokImagesFor } from '../../providers/byokImages';
import { getByokContextTokensForUrl } from '../../providers/byokModelLimits';
import { measureTokens } from '../../tokenMeter';
import { withSourcesSection } from '../agent/agentCitations';
import { runAgent } from '../agent/agentEngine';
import type { AgentRunResult } from '../agent/agentEngine';
import { USE_SKILL_TOOL, runUseSkill } from '../agent/agentSkillTool';
import { AgentRunError, flowStepScope, skillNamedTools } from '../agent/agentTools';
import type { AgentRunFailure, AgentToolScope } from '../agent/agentTools';
import { completionNotice, withCompletionNotice } from '../agent/completion';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';

export const AI_STEP_BUDGET_MS = 10 * 60_000;

export const NOBODY_ANSWERS = 'NOBODY IS WATCHING: this is a step of an automatic flow and its answer goes on as it is, so never ask a question or offer a follow-up. Where something is unclear, make a reasonable assumption and state it.';

const RUN_ERROR_KEYS: Record<AgentRunFailure, string> = {
  invalid_output: 'flow.error.aiStepNoAnswer',
  step_limit: 'agent.error.stepLimit',
  stale_provider: 'agent.error.staleProvider',
};

export interface LlmToolsRequest {
  goal: string;
  skill: string;
  providerUrl: string;
  attachments: string[];
  memory: string;
  botRun: boolean;
  short: boolean;
}

export interface LlmToolsAnswer {
  text: string;
  partial: boolean;
}

type NamedSkill = { entries: AgentSkillEntry[]; loaded: { observation: string; status: 'ok' | 'error' } };

async function loadNamedSkill(name: string, installed: readonly AgentSkillEntry[], scope: AgentToolScope): Promise<NamedSkill> {
  const missing = (): FlowUserError => new FlowUserError('flow.error.aiSkillMissing', { skill: name }, `The skill "${name}" is not installed or cannot run in a flow`);
  const found = installed.find((entry) => entry.name === name);
  if (!found) throw missing();
  const entries = [{ ...found, modelInvocable: true }];
  const loaded = await runUseSkill({ skill: name }, { entries, loaded: [], shell: false, namedTools: skillNamedTools(scope) });
  if (loaded.status !== 'ok') throw missing();
  return { entries, loaded };
}

function answerOf(result: AgentRunResult, short: boolean): LlmToolsAnswer {
  if (result.kind !== 'answer') {
    throw new FlowUserError('flow.error.aiStepAsked', { question: result.question }, `The AI step asked a question instead of answering: ${result.question}`);
  }
  const strings = getLangCache();
  const sourced = short ? result.answer : withSourcesSection(result.answer, result.sources, t(strings, 'search.output.sources'));
  return {
    text: withCompletionNotice(sourced, completionNotice(result.completion, (key, vars) => t(strings, key, vars))),
    partial: result.completion.status === 'partial',
  };
}

export async function runLlmWithTools(request: LlmToolsRequest, deps: FlowExecutorDeps, signal?: AbortSignal): Promise<LlmToolsAnswer> {
  const { providerUrl, attachments, skill } = request;
  const scope = flowStepScope(request.botRun);
  const installed = await listFlowSkills();
  const named = skill ? await loadNamedSkill(skill, installed, scope) : null;
  if (named && attachments.length > 0 && isByokTargetUrl(providerUrl)) await byokImagesFor(providerUrl, attachments, '[Flow]');
  const { onStepOutput: _output, onStepProgress: _progress, onDisplayText: _display, ...agentDeps } = deps;
  try {
    const { result } = await measureTokens(() => withPublicWebOnly(() => runAgent(request.goal, providerUrl, agentDeps, {
      toolScope: scope,
      skillEntries: named ? named.entries : installed.filter((entry) => entry.enabled),
      ...(named ? { resumeFrom: [{ index: 1, tool: USE_SKILL_TOOL, config: { skill }, thought: '', ...named.loaded }] } : {}),
      noConnectors: true,
      unattended: true,
      noQuestions: true,
      answerPrefs: NOBODY_ANSWERS,
      userMemory: request.memory,
      attachments,
      totalBudgetMs: AI_STEP_BUDGET_MS,
      queueWaitIsFree: true,
      getContextTokens: getByokContextTokensForUrl,
      ...(appConfig.syncSystemLanguageToModel ? { answerLanguage: languageForLocale(appConfig.locale) } : {}),
      signal,
    })));
    return answerOf(result, request.short);
  } catch (err) {
    if (!(err instanceof AgentRunError)) throw err;
    throw new FlowUserError(RUN_ERROR_KEYS[err.reason], { provider: err.provider || getProviderLabel(providerUrl) }, err.message);
  }
}
