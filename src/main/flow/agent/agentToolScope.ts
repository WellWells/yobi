import { AGENT_HELP_TOOL } from '../../../shared/agentStepLabel';
import type { SkillType } from '../../../shared/types';
import { AGENT_BUILTIN_TOOLS } from './agentBuiltins';
import type { AgentBuiltinTool } from './agentBuiltins';
import type { KnowledgeScopeEntry } from './agentKnowledge';
import { isLegalTool, LEGAL_TOOLS } from './agentLegal';

export const AGENT_ALLOWED_SKILLS: readonly SkillType[] = [
  'browser',
  'search',
  'research',
  'youtube',
  'youtube_download',
  'gmap_reviews',
  'llm',
  'file_read',
  'file_list',
  'file_write',
  'shell',
  'clipboard',
  'sysinfo',
  'weather',
  'air_quality',
  'stock',
  'forex',
  'almanac',
  'tw_invoice',
  'app_store',
  'random',
  'notify',
];

const ALLOWED_SET = new Set<SkillType>(AGENT_ALLOWED_SKILLS);

export function isAllowedTool(name: string): name is SkillType {
  return ALLOWED_SET.has(name as SkillType);
}

export interface AgentToolScope {
  skills: readonly SkillType[];
  builtins: boolean;
  flows?: boolean;
  delegate?: boolean;
  pictures?: boolean;
  hotelReviews?: boolean;
  documents?: boolean;
  agentSkills?: boolean;
  skillTools?: false;
  knowledge?: readonly KnowledgeScopeEntry[];
}

export function withKnowledgeCapability(scope: AgentToolScope, entries: readonly KnowledgeScopeEntry[]): AgentToolScope {
  const { knowledge: _knowledge, ...rest } = scope;
  return entries.length > 0 ? { ...rest, knowledge: entries } : rest;
}

export function knowledgeOnlyScope(entries: readonly KnowledgeScopeEntry[]): AgentToolScope {
  return { skills: [], builtins: false, knowledge: entries };
}

export function withDocumentCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === (scope.documents === true)) return scope;
  const { documents: _documents, ...rest } = scope;
  return enabled ? { ...rest, documents: true } : rest;
}

export function withPictureCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === (scope.pictures === true)) return scope;
  const { pictures: _pictures, ...rest } = scope;
  return enabled ? { ...rest, pictures: true } : rest;
}

export function withHotelReviewCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === (scope.hotelReviews === true)) return scope;
  const { hotelReviews: _hotelReviews, ...rest } = scope;
  return enabled ? { ...rest, hotelReviews: true } : rest;
}

export function withMapsConnector(scope: AgentToolScope, held: boolean): AgentToolScope {
  return held ? { ...scope, skills: scope.skills.filter((skill) => skill !== 'gmap_reviews') } : scope;
}

export const SUBAGENT_EXCLUDED_SKILLS: ReadonlySet<SkillType> = new Set<SkillType>(['shell', 'file_write', 'youtube_download', 'notify', 'clipboard']);

export const CONFIRM_REQUIRED_TOOLS: ReadonlySet<string> = new Set<SkillType>(['shell']);

export function readOnlyScope(scope: AgentToolScope): AgentToolScope {
  return {
    skills: scope.skills.filter((skill) => !SUBAGENT_EXCLUDED_SKILLS.has(skill)),
    builtins: false,
    delegate: false,
    ...(scope.knowledge?.length ? { knowledge: scope.knowledge } : {}),
  };
}

export function skillTestScope(): AgentToolScope {
  return { skills: AGENT_ALLOWED_SKILLS.filter((skill) => !SUBAGENT_EXCLUDED_SKILLS.has(skill)), builtins: false, agentSkills: true };
}

export const FULL_TOOL_SCOPE: AgentToolScope = {
  skills: AGENT_ALLOWED_SKILLS,
  builtins: true,
};

export const WEB_TOOL_SCOPE: AgentToolScope = {
  ...FULL_TOOL_SCOPE,
  skills: AGENT_ALLOWED_SKILLS.filter((skill) => skill !== 'shell' && skill !== 'clipboard'),
};

export const BOT_TOOL_SCOPE: AgentToolScope = {
  skills: AGENT_ALLOWED_SKILLS.filter((skill) => skill !== 'shell' && skill !== 'file_write' && skill !== 'youtube_download'),
  builtins: true,
  flows: false,
};

export const WEB_SKILLS: readonly SkillType[] = ['search', 'research', 'browser'];

export const WEB_SKILL_SET = new Set<SkillType>(WEB_SKILLS);

export function isWebTool(tool: string): boolean {
  return WEB_SKILL_SET.has(tool as SkillType) || tool === 'agoda_reviews' || tool === 'image_search' || tool === 'movie_info' || tool === 'price_search' || isLegalTool(tool);
}

export function withWebCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled) return scope;
  return withHotelReviewCapability({ ...scope, skills: scope.skills.filter((skill) => !WEB_SKILL_SET.has(skill)) }, false);
}

export const LOCAL_SKILLS: readonly SkillType[] = ['file_read', 'file_list', 'clipboard', 'sysinfo', 'notify'];

const LOCAL_SKILL_SET = new Set<SkillType>(LOCAL_SKILLS);

export function withLocalCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled) return scope;
  return { ...scope, skills: scope.skills.filter((skill) => !LOCAL_SKILL_SET.has(skill)) };
}

export function withFlowCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  if (enabled === scopeHasFlowTools(scope) || !scope.builtins) return scope;
  return { ...scope, flows: enabled };
}

export function withShellCapability(scope: AgentToolScope, enabled: boolean): AgentToolScope {
  const has = scope.skills.includes('shell');
  if (enabled === has) return scope;
  return {
    ...scope,
    skills: enabled ? [...scope.skills, 'shell'] : scope.skills.filter((skill) => skill !== 'shell'),
  };
}

export const BOT_CHAT_TOOL_SCOPE: AgentToolScope = {
  skills: ['search', 'research', 'browser', 'youtube', 'gmap_reviews', 'weather', 'air_quality', 'stock', 'forex', 'almanac', 'tw_invoice', 'app_store', 'random'],
  builtins: false,
};

export function flowStepScope(botRun: boolean): AgentToolScope {
  return { skills: [...BOT_CHAT_TOOL_SCOPE.skills, ...(botRun ? [] : ['sysinfo' as const])], builtins: false, agentSkills: true };
}

export type AgentHelpTool = typeof AGENT_HELP_TOOL;

export function isHelpTool(name: string): name is AgentHelpTool {
  return name === AGENT_HELP_TOOL;
}

export function scopeHasImageSearch(scope: AgentToolScope): boolean {
  return scope.pictures === true && scope.skills.includes('search');
}

export function scopeHasFlowTools(scope: AgentToolScope): boolean {
  return scope.builtins && scope.flows !== false;
}

export function builtinNames(scope: AgentToolScope): AgentBuiltinTool[] {
  const flows = scopeHasFlowTools(scope);
  return AGENT_BUILTIN_TOOLS.filter((tool) => {
    if (scope.skillTools === false && SKILL_NAMED_TOOLS.includes(tool)) return false;
    if (tool === 'draw_image') return scope.pictures === true;
    if (tool === 'image_search') return scopeHasImageSearch(scope);
    if (tool === 'agoda_reviews') return scope.hotelReviews === true;
    if (tool === 'export_file') return scope.documents === true;
    if (tool === 'kb_search') return (scope.knowledge?.length ?? 0) > 0;
    if (tool === 'use_skill') return scope.agentSkills === true;
    if (tool === 'movie_info') return scope.agentSkills === true && scope.skills.includes('browser');
    if (tool === 'price_search') return scope.agentSkills === true;
    if (tool === 'ai_usage') return scope.agentSkills === true && scope.skills.includes('shell') && scope.skills.includes('sysinfo');
    if (isLegalTool(tool)) return scope.agentSkills === true && scope.skills.includes('browser');
    if (!scope.builtins) return false;
    return tool === 'delegate' ? scope.delegate === true : flows;
  });
}

export const SKILL_NAMED_TOOLS: readonly AgentBuiltinTool[] = ['movie_info', 'price_search', 'ai_usage', ...LEGAL_TOOLS];

export function toolNames(scope: AgentToolScope): string[] {
  return [
    ...scope.skills,
    ...builtinNames(scope),
    AGENT_HELP_TOOL,
  ];
}
