import { LEGAL_ADVISOR_SKILL, LEGAL_INTAKE_MAX_CHARS, type LegalConsultationResult } from '../../shared/legalAdvisor';
import type { FlowExecutorDeps } from '../flow/types';
import { runAgent } from '../flow/agent/agentEngine';
import { withSourcesSection } from '../flow/agent/agentCitations';
import { runUseSkill } from '../flow/agent/agentSkillTool';
import { skillNamedTools, type AgentToolScope } from '../flow/agent/agentTools';
import { getByokContextTokensForUrl } from '../providers/byokModelLimits';
import { t } from '../i18n';
import { installedSkillDir, listAgentSkills } from './skillStore';
import { askerStrings } from '../askerLanguage';

export async function runLegalAdvisor(
  preview: unknown, providerUrl: string, deps: FlowExecutorDeps, signal: AbortSignal, previousAnswer?: unknown,
): Promise<LegalConsultationResult> {
  const strings = askerStrings();
  if (typeof preview !== 'string' || !preview.trim() || preview.length > LEGAL_INTAKE_MAX_CHARS) {
    return { ok: false, error: t(strings, 'legalIntake.invalid') };
  }
  if (previousAnswer !== undefined && (typeof previousAnswer !== 'string' || previousAnswer.length > LEGAL_INTAKE_MAX_CHARS)) {
    return { ok: false, error: t(strings, 'legalIntake.invalid') };
  }
  const offered = (await listAgentSkills()).filter((entry) => entry.name === LEGAL_ADVISOR_SKILL);
  const entries = offered.length || !(await installedSkillDir(LEGAL_ADVISOR_SKILL))
    ? offered : [{ name: LEGAL_ADVISOR_SKILL, trigger: '', modelInvocable: true }];
  const scope: AgentToolScope = { skills: ['browser'], builtins: false, agentSkills: true };
  const config = { skill: LEGAL_ADVISOR_SKILL };
  const loaded = await runUseSkill(config, { entries, loaded: [], shell: false, namedTools: skillNamedTools(scope) });
  if (loaded.status !== 'ok') return { ok: false, error: t(strings, 'legalIntake.unavailable') };
  const result = await runAgent(preview, providerUrl, deps, {
    toolScope: scope,
    skillEntries: entries,
    resumeFrom: [{ index: 1, tool: 'use_skill', config, thought: '', ...loaded }],
    noConnectors: true,
    ...(previousAnswer ? { replyTo: { from: 'Assistant', text: previousAnswer, self: true } } : {}),
    getContextTokens: getByokContextTokensForUrl,
    signal,
  });
  if (result.kind !== 'answer') return { ok: true, answer: result.question };
  return { ok: true, answer: withSourcesSection(result.answer, result.sources, t(strings, 'search.output.sources')) };
}
