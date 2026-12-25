import * as os from 'node:os';
import * as path from 'node:path';
import { AGENT_HELP_TOOL } from '../../../shared/agentStepLabel';
import type { SkillType } from '../../../shared/types';
import { SKILL_SPECS, SKILLS_WITHOUT_OUTPUT_KEY } from '../../../shared/flowSkillSchema';
import type { SkillSpec } from '../../../shared/flowSkillSchema';
import { unwrapMarkdownLink } from '../../../shared/markdownLinkUnwrap';
import { buildBuiltinCatalog, builtinToolEntry } from './agentBuiltins';
import type { AgentBuiltinTool } from './agentBuiltins';
import { FULL_TOOL_SCOPE, isHelpTool, scopeHasImageSearch, scopeHasFlowTools, builtinNames, SKILL_NAMED_TOOLS, toolNames } from './agentToolScope';
import type { AgentToolScope } from './agentToolScope';
import { AGENT_BRIEF_ONLY_TOOLS, AGENT_TOOL_BRIEFS, AGENT_TOOL_DOCS, agentFieldsOf, visibleFieldsOf } from './agentToolDocs';

export {
  AGENT_ALLOWED_SKILLS, isAllowedTool, withKnowledgeCapability, knowledgeOnlyScope, withDocumentCapability,
  withPictureCapability, withHotelReviewCapability, withMapsConnector, SUBAGENT_EXCLUDED_SKILLS,
  CONFIRM_REQUIRED_TOOLS, readOnlyScope, skillTestScope, FULL_TOOL_SCOPE, WEB_TOOL_SCOPE, BOT_TOOL_SCOPE,
  WEB_SKILLS, isWebTool, withWebCapability, LOCAL_SKILLS, withLocalCapability, withFlowCapability,
  withShellCapability, BOT_CHAT_TOOL_SCOPE, flowStepScope, isHelpTool, scopeHasImageSearch, scopeHasFlowTools,
} from './agentToolScope';
export type { AgentToolScope, AgentHelpTool } from './agentToolScope';
export { AGENT_BRIEF_ONLY_TOOLS, AGENT_FIELD_DEFAULTS, agentFieldsOf, visibleFieldsOf } from './agentToolDocs';
export {
  stepNumberIn, readMemoryLines, withMemoryLines, readChoices, readCompletion, looksLikeRawData,
  validateFinalAnswer, validateAgentAction,
} from './agentAction';
export type { AgentAction, FinalAnswer, AskGate } from './agentAction';

export type AgentScopeFailure = 'not-connected' | 'no-room';

const SCOPE_FAILURE_TEXT: Record<AgentScopeFailure, string> = {
  'not-connected': 'MCP server is not connected',
  'no-room': 'MCP catalog does not fit',
};

export class AgentScopeError extends Error {
  constructor(readonly reason: AgentScopeFailure) {
    super(SCOPE_FAILURE_TEXT[reason]);
    this.name = 'AgentScopeError';
  }
}

export type AgentRunFailure = 'invalid_output' | 'step_limit' | 'stale_provider';

export class AgentRunError extends Error {
  constructor(readonly reason: AgentRunFailure, detail: string, readonly provider = '') {
    super(detail);
    this.name = 'AgentRunError';
  }
}

export { AGENT_HELP_TOOL };

const BRIEF_ONLY_SET = new Set<SkillType>(AGENT_BRIEF_ONLY_TOOLS);

export function describeShellHost(platform: string, release: string, loginShell: string | undefined): string {
  if (platform === 'win32') {
    const [major, , build] = release.split('.').map(Number);
    const name = major === 10 ? (build >= 22_000 ? 'Windows 11' : 'Windows 10') : 'Windows';
    return `Host: ${name}, cmd ("shell": "powershell" for PowerShell).`;
  }
  const shell = path.basename(loginShell || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash'));
  return `Host: ${platform === 'darwin' ? 'macOS' : 'Linux'}, ${shell}.`;
}

function shellHostNote(): string {
  return describeShellHost(process.platform, os.release(), process.env.SHELL);
}

function withHostNote(type: SkillType, text: string): string {
  return type === 'shell' ? `${text} ${shellHostNote()}` : text;
}

function renderAgentToolLine(spec: SkillSpec): string {
  const doc = AGENT_TOOL_DOCS[spec.type];
  const summary = withHostNote(spec.type, doc?.summary ?? spec.summary);
  const visibleFields = agentFieldsOf(spec);
  const fields = visibleFields.length === 0
    ? 'no config.'
    : `config keys: ${visibleFields
        .map((f) => `"${f.key}" (${f.desc}${f.required ? '; REQUIRED' : ''})`)
        .join('; ')}`;
  const hasOutput = !SKILLS_WITHOUT_OUTPUT_KEY.includes(spec.type);
  const returns = hasOutput && doc?.output ? ` → returns: ${doc.output}` : '';
  return `- "${spec.type}": ${summary} ${fields}${returns}`;
}

export const OPTS_MARKER = '[+opts]';

function renderBriefToolLine(spec: SkillSpec): string {
  const brief = withHostNote(spec.type, AGENT_TOOL_BRIEFS[spec.type] ?? spec.brief);
  const visibleFields = visibleFieldsOf(spec);
  const required = visibleFields.filter((f) => f.required).map((f) => `"${f.key}"`);
  const config = required.length > 0 ? `config: ${required.join(', ')} (REQUIRED).` : 'config: none required.';
  const opts = visibleFields.some((f) => !f.required) ? ` ${OPTS_MARKER}` : '';
  return `- "${spec.type}": ${brief} ${config}${opts}`;
}

function helpToolLine(): string {
  return [
    `- "${AGENT_HELP_TOOL}": Another tool's FULL entry (optional config keys, exact output), before calling it.`,
    'config keys: "tool" (its name; REQUIRED) → returns: that entry.',
  ].join(' ');
}

function optsFooter(): string {
  return `A line marked ${OPTS_MARKER} shows only its REQUIRED config; call "${AGENT_HELP_TOOL}" first for its optional settings or exact output shape.`;
}

function specsForAgent(scope: AgentToolScope = FULL_TOOL_SCOPE): SkillSpec[] {
  const allowed = new Set<SkillType>(scope.skills);
  return SKILL_SPECS.filter((spec) => allowed.has(spec.type));
}

export function skillNamedTools(scope: AgentToolScope): Record<string, string> {
  const callable = builtinNames(scope);
  return Object.fromEntries(SKILL_NAMED_TOOLS.filter((tool) => callable.includes(tool)).map((tool) => [tool, builtinToolEntry(tool)]));
}

function builtinCatalogFor(scope: AgentToolScope): string {
  return buildBuiltinCatalog(
    scope.builtins && scope.delegate === true,
    scopeHasFlowTools(scope),
    scope.pictures === true,
    scope.hotelReviews === true,
    scope.documents === true,
    scope.agentSkills === true,
    scope.knowledge ?? [],
    scopeHasImageSearch(scope),
  );
}

export function buildToolCatalog(scope: AgentToolScope = FULL_TOOL_SCOPE, allBrief = false): string {
  const blocks: string[] = [];
  if (scope.skills.length > 0) {
    blocks.push(specsForAgent(scope)
      .map((spec) => (allBrief || BRIEF_ONLY_SET.has(spec.type)
        ? renderBriefToolLine(spec)
        : renderAgentToolLine(spec)))
      .join('\n'));
  }
  const builtinCatalog = builtinCatalogFor(scope);
  if (builtinCatalog) blocks.push(builtinCatalog);
  blocks.push(helpToolLine(), optsFooter());
  return blocks.join('\n');
}

export function describeToolSpec(name: string, scope: AgentToolScope = FULL_TOOL_SCOPE): string {
  const wanted = name.trim();
  if (!wanted) return 'ERROR: "tool" is required — name the tool you want the full entry for.';
  if (isHelpTool(wanted)) return helpToolLine();
  if (builtinNames(scope).includes(wanted as AgentBuiltinTool)) {
    const line = builtinToolEntry(wanted as AgentBuiltinTool);
    if (line) return line;
  }
  const spec = specsForAgent(scope).find((entry) => entry.type === wanted);
  if (!spec) {
    return `ERROR: "${wanted}" is not one of your tools. Pick one from TOOLS: ${toolNames(scope).join(', ')}.`;
  }
  return renderAgentToolLine(spec);
}

export { unwrapMarkdownLink };
