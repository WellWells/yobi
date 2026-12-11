import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { AgentSkillView, SkillIssue, SkillRuntime, SkillSaveResult } from '../../../../../../shared/agentSkills';
import type { ScriptRunResult, SkillCheckIssue } from '../../../../../../shared/skillAuthoring';

type T = (key: string) => string;

export function skillIssueText(issue: SkillIssue | Extract<SkillSaveResult, { ok: false }>['issue'], t: T): string {
  if (issue.code === 'bundledName') return fillTemplate(t('settings.skills.bundled.reservedName'), { detail: issue.detail ?? '' });
  if (issue.code === 'bundledRename') return t('settings.skills.bundled.noRename');
  return fillTemplate(t(`settings.skills.issue.${issue.code}`), { detail: issue.detail ?? '' });
}

function checkKey(issue: SkillCheckIssue): string {
  if (issue.code === 'missingFile' && !issue.detail) return 'missingFile.self';
  return issue.code;
}

export function skillCheckText(issue: SkillCheckIssue, t: T): string {
  if (issue.code === 'skillMd' && issue.detail) return skillIssueText({ code: issue.detail } as SkillIssue, t);
  return fillTemplate(t(`settings.skills.check.${checkKey(issue)}`), { file: issue.file ?? '', detail: issue.detail ?? '' });
}

export function runFailureText(run: ScriptRunResult, t: T): string {
  if (run.timedOut) return t('settings.skills.run.timeout');
  if (run.exitCode === null) return t('settings.skills.run.crashed');
  return fillTemplate(t('settings.skills.run.exit'), { code: String(run.exitCode) });
}

const RUNTIME_LABEL: Record<SkillRuntime, string> = {
  python: 'Python',
  node: 'Node.js',
  shell: 'sh',
  powershell: 'PowerShell',
  batch: 'cmd',
};

export function runtimeLabels(needs: readonly SkillRuntime[]): string[] {
  return needs.map((need) => RUNTIME_LABEL[need]);
}

export function bundledSkillName(skill: AgentSkillView, t: (key: string) => string): string {
  return skill.bundled ? t(`settings.skills.bundled.${skill.bundled.interfaceId}.name`) : skill.name;
}
