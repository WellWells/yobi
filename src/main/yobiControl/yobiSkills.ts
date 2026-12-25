import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { AgentSkillView } from '../../shared/agentSkills';
import { ToolError } from '../mcp/inProcessServer';
import { ALSO_NAMED } from '../mcp/schemaAliases';

export type YobiSkill = Pick<AgentSkillView, 'name' | 'description' | 'enabled'> & { installed: boolean; builtIn: boolean };

export interface YobiSkillDeps {
  skills: () => Promise<YobiSkill[]>;
  setSkillEnabled: (name: string, enabled: boolean) => Promise<boolean>;
  skillsChanged: () => void;
}

export const YOBI_SKILL_TOOLS: Tool[] = [
  {
    name: 'yobi_list_skills',
    description: 'List Yobi\'s agent skills with their on/off state.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List skills', readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  },
  {
    name: 'yobi_set_skills_enabled',
    description: 'Turn Yobi\'s agent skills on or off by name. List them first; the user confirms the change.',
    inputSchema: {
      type: 'object',
      properties: {
        skills: { type: 'array', items: { type: 'string' }, description: 'Skill names exactly as yobi_list_skills gives them', [ALSO_NAMED]: ['names', 'skill', 'name'] },
        enabled: { type: 'boolean', description: 'true = on, false = off' },
      },
      required: ['skills', 'enabled'],
    },
    annotations: { title: 'Turn skills on or off', readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
];

const DESCRIPTION_MAX = 160;

export async function listYobiSkills(deps: YobiSkillDeps): Promise<unknown> {
  const skills = (await deps.skills()).filter((skill) => skill.installed);
  return {
    total: skills.length,
    enabled: skills.filter((skill) => skill.enabled).length,
    skills: skills.map(({ name, description, enabled, builtIn }) => ({
      name,
      enabled,
      ...(builtIn ? { built_in: true } : {}),
      what: description.length > DESCRIPTION_MAX ? `${description.slice(0, DESCRIPTION_MAX)}…` : description,
    })),
  };
}

interface SkillPlan {
  enabled: boolean;
  skills: YobiSkill[];
}

export async function planSkills(deps: Pick<YobiSkillDeps, 'skills'>, args: Record<string, unknown>): Promise<SkillPlan | string> {
  const typed = (Array.isArray(args.skills) ? args.skills : [args.skills])
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    .map((value) => value.trim());
  if (typed.length === 0) return 'Nothing was changed. skills must name at least one skill.';
  if (typeof args.enabled !== 'boolean') return 'Nothing was changed. enabled must be true or false.';
  const all = (await deps.skills()).filter((skill) => skill.installed);
  const picked = new Map<string, YobiSkill>();
  for (const name of typed) {
    const skill = all.find((each) => each.name.toLowerCase() === name.toLowerCase());
    if (!skill) return `Nothing was changed. No skill is named "${name.slice(0, 80)}". The skills are: ${all.map((each) => each.name).join(', ')}.`;
    picked.set(skill.name, skill);
  }
  return { enabled: args.enabled, skills: [...picked.values()] };
}

export async function setSkillsEnabled(deps: YobiSkillDeps, args: Record<string, unknown>): Promise<unknown> {
  const plan = await planSkills(deps, args);
  if (typeof plan === 'string') throw new ToolError('invalid_arguments', plan);
  const { enabled, skills } = plan;
  const rows = [];
  for (const skill of skills) {
    if (skill.enabled === enabled) rows.push({ name: skill.name, result: enabled ? 'already on' : 'already off' });
    else if (await deps.setSkillEnabled(skill.name, enabled)) rows.push({ name: skill.name, result: enabled ? 'turned on' : 'turned off' });
    else rows.push({ name: skill.name, result: 'not changed: it is no longer installed' });
  }
  deps.skillsChanged();
  return { skills: rows };
}
