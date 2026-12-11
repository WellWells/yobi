import type { AgentSkillView } from '../../../../shared/agentSkills';
import { bundledSkillName, runtimeLabels } from '../settings/sections/skills/skillText';

export function flowSkillChoices(skills: readonly AgentSkillView[]): AgentSkillView[] {
  return skills.filter((skill) => !skill.bundled || (skill.bundled.installed && skill.bundled.inFlows));
}

export function flowSkillName(skills: readonly AgentSkillView[], name: string, t: (key: string) => string): string | undefined {
  const found = flowSkillChoices(skills).find((skill) => skill.name === name);
  return found && bundledSkillName(found, t);
}

export function scriptsNotRun(skill: AgentSkillView): string[] {
  return [
    ...runtimeLabels(skill.needs.filter((need) => need !== 'node')),
    ...(skill.scripts.some((file) => /\.ts$/i.test(file)) ? ['TypeScript'] : []),
  ];
}
