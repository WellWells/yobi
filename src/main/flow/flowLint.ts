import type {
  FlowBuildBlocker, FlowBuildIssue, FlowDefinition, SkillInstance, SkillType,
} from '../../shared/types';
import { parseBotPlatform } from '../../shared/types';
import { SKILL_SPECS } from '../../shared/flowSkillSpecs';
import { botStepTargets, LINE_SELF_MAX_RECIPIENTS, splitTargets } from '../../shared/botRecipients';
import type { RecipientIssue } from '../../shared/botRecipients';
import type { CalendarIssue } from './flowCalendars';
import { variableRunAsCommand } from './shellValues';
import { isPcAccount } from '../line/flowLineAccount';

const REQUIRED_FIELDS = new Map<SkillType, string[]>(
  SKILL_SPECS.map((spec) => [spec.type, spec.fields.filter((f) => f.required).map((f) => f.key)]),
);

const PLACEHOLDER_RE = /example\.(?:com|org|net)|\byour[_-]?(?:feed|url|email|token|key|channel)\b|^<[^>]+>$|^(?:xxx+|todo|tbd|\.\.\.)$/i;

function isBlank(value: string | undefined): boolean {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return true;
  if (trimmed.includes('{{')) return false;
  return PLACEHOLDER_RE.test(trimmed);
}

function blankIssues(steps: readonly SkillInstance[]): FlowBuildIssue[] {
  const issues: FlowBuildIssue[] = [];
  steps.forEach((step, index) => {
    for (const key of REQUIRED_FIELDS.get(step.type) ?? []) {
      if (!isBlank(step.config[key])) continue;
      issues.push({ kind: 'blank', step: index + 1, skill: step.type, detail: key });
    }
  });
  return issues;
}

const FAIL_SOFT_SKILLS = new Set<SkillType>(['browser', 'llm', 'bot', 'line_send', 'x_thread', 'x_media']);

function failSoftIssues(steps: readonly SkillInstance[]): FlowBuildIssue[] {
  const issues: FlowBuildIssue[] = [];
  let depth = 0;
  steps.forEach((step, index) => {
    if (step.type === 'loop') {
      depth++;
      return;
    }
    if (step.type === 'end_loop') {
      depth = Math.max(0, depth - 1);
      return;
    }
    if (depth === 0 || !FAIL_SOFT_SKILLS.has(step.type)) return;
    if ((step.config.emitFailFlag ?? '').trim() === 'true') return;
    issues.push({ kind: 'failsoft', step: index + 1, skill: step.type, detail: 'emitFailFlag' });
  });
  return issues;
}

function setupIssues(
  steps: readonly SkillInstance[],
  blocked: readonly FlowBuildBlocker[],
): FlowBuildIssue[] {
  if (blocked.length === 0) return [];
  const needBySkill = new Map(blocked.map((entry) => [entry.skill, entry.need]));
  const issues: FlowBuildIssue[] = [];
  steps.forEach((step, index) => {
    const need = needBySkill.get(step.type);
    if (need) issues.push({ kind: 'setup', step: index + 1, skill: step.type, detail: need });
  });
  return issues;
}

function isLineSelfBot(step: SkillInstance): boolean {
  return step.type === 'bot' && parseBotPlatform(step.config.platform) === 'lineSelf';
}

function ownLineTargets(step: SkillInstance): string | null {
  if (step.type === 'line_send') return step.config.to ?? '';
  if (isLineSelfBot(step)) return botStepTargets(step.config);
  return null;
}

function usesLineAccount(step: SkillInstance): boolean {
  return step.type === 'line_read' || step.type === 'line_send' || isLineSelfBot(step);
}

function lineVariableIssues(steps: readonly SkillInstance[]): FlowBuildIssue[] {
  const issues: FlowBuildIssue[] = [];
  steps.forEach((step, index) => {
    if (!usesLineAccount(step)) return;
    const keys = step.type === 'line_send' ? ['to', 'account'] : ['account'];
    for (const key of keys) {
      if ((step.config[key] ?? '').includes('{{')) issues.push({ kind: 'variable', step: index + 1, skill: step.type, detail: key });
    }
  });
  return issues;
}

function shellVariableIssues(steps: readonly SkillInstance[]): FlowBuildIssue[] {
  return steps.flatMap((step, index): FlowBuildIssue[] => {
    const name = step.type === 'shell' ? variableRunAsCommand(step.config) : null;
    return name ? [{ kind: 'shellVariable', step: index + 1, skill: step.type, detail: name }] : [];
  });
}

interface LineHere {
  linePc?: boolean;
  lineUnavailable?: boolean;
}

function lineUseIssues(steps: readonly SkillInstance[], line: LineHere): FlowBuildIssue[] {
  const issues: FlowBuildIssue[] = [];
  steps.forEach((step, index) => {
    if (!usesLineAccount(step)) return;
    if (line.lineUnavailable) issues.push({ kind: 'lineUnavailable', step: index + 1, skill: step.type, detail: '' });
    else if (line.linePc === false && isPcAccount(step.config.account)) issues.push({ kind: 'linePc', step: index + 1, skill: step.type, detail: 'account' });
  });
  return issues;
}

function recipientCapIssues(steps: readonly SkillInstance[]): FlowBuildIssue[] {
  const issues: FlowBuildIssue[] = [];
  steps.forEach((step, index) => {
    const targets = ownLineTargets(step);
    if (targets === null) return;
    const count = new Set(splitTargets(targets)).size;
    if (count > LINE_SELF_MAX_RECIPIENTS) issues.push({ kind: 'tooManyRecipients', step: index + 1, skill: step.type, detail: String(count) });
  });
  return issues;
}

export function lintGeneratedFlow(
  flow: FlowDefinition,
  blocked: readonly FlowBuildBlocker[] = [],
  line: LineHere = {},
): FlowBuildIssue[] {
  return [
    ...blankIssues(flow.steps),
    ...failSoftIssues(flow.steps),
    ...setupIssues(flow.steps, blocked),
    ...recipientCapIssues(flow.steps),
    ...lineVariableIssues(flow.steps),
    ...shellVariableIssues(flow.steps),
    ...lineUseIssues(flow.steps, line),
  ];
}

export function calendarBuildIssues(issues: readonly CalendarIssue[]): FlowBuildIssue[] {
  return issues.map((issue): FlowBuildIssue => ({ kind: 'calendar', step: issue.index + 1, skill: 'calendar', detail: issue.name }));
}

export function recipientBuildIssues(issues: readonly RecipientIssue[]): FlowBuildIssue[] {
  return issues.map((issue): FlowBuildIssue => (issue.kind === 'broadcast'
    ? { kind: 'broadcast', step: issue.index + 1, skill: 'bot', detail: String(issue.count) }
    : { kind: 'recipient', step: issue.index + 1, skill: 'bot', detail: issue.token }));
}
