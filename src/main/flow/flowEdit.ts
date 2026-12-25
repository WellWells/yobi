import type { AgentFlowRecipient, FlowBuildIssue, FlowDefinition, SkillType } from '../../shared/types';
import { ALWAYS_INCLUDED_SKILLS, MAX_SELECTED_SKILLS, SKILL_TYPES, buildFlowEditPrompt } from '../../shared/flowSkillSchema';
import { flowRecipients, resolveFlowRecipients } from '../../shared/botRecipients';
import type { RecipientDirectory } from '../../shared/botRecipients';
import { withRecipientQuestion } from '../../shared/botRecipientQuestion';
import type { RecipientWording } from '../../shared/botRecipientQuestion';
import { lazyRecipients, recipientWording } from './botRecipientDirectory';
import { assessFlowSupport, flowPromptOverflow, reviseFlowDefinition } from './flowGenerator';
import { revisionTooLong } from './flowBuildTooLong';
import { calendarBuildIssues, lintGeneratedFlow, recipientBuildIssues } from './flowLint';
import { exactFlows, fragmentFlows, normalizeFlowName, searchFlows } from './flowQuery';
import { SENSITIVE_STEP_TYPES, diffFlows, isEmptyDiff, mergeRevision, sameStep } from './flowRevision';
import type { FlowDiff } from './flowRevision';
import { lineIntegrations, probeReadiness, snapshotIntegrations } from './flowReadiness';
import type { IntegrationSnapshot } from './flowReadiness';
import type { FlowExecutorDeps } from './types';
import { sendLog } from '../helpers';
import { settleFlowCalendars } from './flowCalendars';
import type { CalendarLookup } from '../calendar/calendarStore';

export { diffFlows, isEmptyDiff, mergeRevision } from './flowRevision';
export type { FlowDiff, StepRef } from './flowRevision';

export interface FlowRef {
  id: string;
  name: string;
}


export type EditTarget =
  | { kind: 'found'; flow: FlowDefinition }
  | { kind: 'none' | 'ambiguous'; candidates: FlowDefinition[] };

const MAX_CANDIDATES = 8;

function candidatesFrom(flows: readonly FlowDefinition[], recent: readonly FlowRef[], pool?: readonly FlowDefinition[]): FlowDefinition[] {
  const recentIds = [...recent].reverse().map((ref) => ref.id);
  const rank = (flow: FlowDefinition): number => {
    const index = recentIds.indexOf(flow.id);
    return index >= 0 ? index : recentIds.length;
  };
  return [...(pool ?? flows)]
    .sort((a, b) => rank(a) - rank(b) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
    .slice(0, MAX_CANDIDATES);
}

function preferRecent(matches: readonly FlowDefinition[], recent: readonly FlowRef[]): FlowDefinition | null {
  for (const ref of [...recent].reverse()) {
    const hit = matches.find((flow) => flow.id === ref.id);
    if (hit) return hit;
  }
  return null;
}

export function resolveEditTarget(
  query: string,
  flows: readonly FlowDefinition[],
  recent: readonly FlowRef[],
): EditTarget {
  if (!normalizeFlowName(query)) {
    const last = preferRecent(flows, recent);
    return last ? { kind: 'found', flow: last } : { kind: 'none', candidates: candidatesFrom(flows, recent) };
  }
  const exact = exactFlows(query, flows);
  const matches = exact.length > 0 ? exact : fragmentFlows(query, flows);
  if (matches.length === 1) return { kind: 'found', flow: matches[0]! };
  if (matches.length > 1) {
    const recentHit = preferRecent(matches, recent);
    return recentHit ? { kind: 'found', flow: recentHit } : { kind: 'ambiguous', candidates: candidatesFrom(flows, recent, matches) };
  }
  const fits = searchFlows(query, flows);
  const rest = candidatesFrom(flows, recent).filter((flow) => !fits.includes(flow));
  return { kind: 'none', candidates: [...fits, ...rest].slice(0, MAX_CANDIDATES) };
}

const SAVED_FLOW_RE = /Saved the flow "(.+?)"/;

export function conversationFlowRefs(
  runs: ReadonlyArray<{ flows?: readonly FlowRef[]; turns?: ReadonlyArray<{ tool: string; status: string; observation: string }> }>,
  listFlows: () => readonly FlowDefinition[],
): FlowRef[] {
  const recorded: FlowRef[] = [];
  const legacyNames: Array<{ at: number; name: string }> = [];
  for (const run of runs) {
    if (run.flows?.length) {
      recorded.push(...run.flows);
      continue;
    }
    for (const turn of run.turns ?? []) {
      if (turn.tool !== 'build_flow' || turn.status !== 'ok') continue;
      const name = SAVED_FLOW_RE.exec(turn.observation)?.[1];
      if (name) legacyNames.push({ at: recorded.length, name });
      if (name) recorded.push({ id: '', name });
    }
  }
  if (recorded.length === 0) return [];
  const flows = listFlows();
  for (const { at, name } of legacyNames) {
    const matches = flows.filter((flow) => flow.name === name);
    recorded[at] = matches.length === 1 ? { id: matches[0]!.id, name } : { id: '', name };
  }
  return recorded.filter((ref) => ref.id && flows.some((flow) => flow.id === ref.id));
}

const CONTROL = new Set<string>(ALWAYS_INCLUDED_SKILLS);
const KNOWN = new Set<string>(SKILL_TYPES);

function workingSkills(types: readonly string[]): SkillType[] {
  return [...new Set(types.filter((type): type is SkillType => KNOWN.has(type) && !CONTROL.has(type)))];
}

export function describeFlowForEdit(flow: FlowDefinition, change: string): string {
  const steps = flow.steps.map((step, index) => `${index + 1}. ${step.label} [${step.type}]`).join('\n');
  return [
    `Change a flow the user already has, "${flow.name}"${flow.description ? ` — ${flow.description}` : ''}.`,
    `It starts by: ${flow.trigger.type}. Its steps now:`,
    steps,
    'Everything already in the flow is settled; ask only about what the change itself leaves open.',
    'The change:',
    change.trim(),
  ].join('\n');
}

export interface FlowEditRequest {
  flow: FlowDefinition;
  change: string;
  deps: FlowExecutorDeps;
  save: (flow: FlowDefinition) => Promise<FlowDefinition>;
  providerUrl?: string;
  words?: string;
  confirm?: (flow: FlowDefinition, diff: FlowDiff, recipients: AgentFlowRecipient[], paused: boolean) => Promise<boolean>;
  pausesFor?: (next: FlowDefinition) => Promise<boolean>;
  onPhase?: (phase: 'understand' | 'build' | 'verify') => void;
  recipients?: RecipientDirectory;
  wording?: RecipientWording;
  snapshot?: IntegrationSnapshot;
  calendars?: (ref: string) => CalendarLookup;
}

export type FlowEditOutcome =
  | { status: 'saved'; flow: FlowDefinition; diff: FlowDiff; issues: FlowBuildIssue[]; paused: boolean }
  | { status: 'questions'; questions: string[] }
  | { status: 'unchanged' }
  | { status: 'declined' }
  | { status: 'failed'; error: string };

export async function runFlowEdit(request: FlowEditRequest): Promise<FlowEditOutcome> {
  const { flow: original, deps } = request;
  const change = request.change.trim();
  if (!change) return { status: 'failed', error: 'Empty change request' };
  const existing = workingSkills(original.steps.map((step) => step.type));
  if (existing.length > MAX_SELECTED_SKILLS) {
    return { status: 'failed', error: `This flow uses ${existing.length} kinds of step, more than can be revised in one go — the user has to change it in the flow editor.` };
  }
  const overChars = flowPromptOverflow(buildFlowEditPrompt(original, change, existing), request.providerUrl);
  if (overChars !== null) return { status: 'failed', error: revisionTooLong(overChars, change) };
  const words = request.words ?? change;
  const recipients = lazyRecipients(request.recipients);

  request.onPhase?.('understand');
  const assessed = await assessFlowSupport(describeFlowForEdit(original, change), deps, {
    ...(request.providerUrl ? { providerUrl: request.providerUrl } : {}),
  });
  if (!assessed.ok) return { status: 'failed', error: assessed.error };
  let assessment = assessed.assessment;
  if (assessment.verdict === 'none') {
    return { status: 'failed', error: assessment.gaps[0] ?? 'No Yobi skill can make this change' };
  }
  if (assessment.skills.includes('bot')) {
    assessment = withRecipientQuestion(assessment, words, await recipients(), request.wording ?? recipientWording());
  }
  if (assessment.questions.length > 0) return { status: 'questions', questions: assessment.questions };

  const skills = [...new Set([...existing, ...workingSkills(assessment.skills)])];
  request.onPhase?.('build');
  const revised = await reviseFlowDefinition(original, change, skills, deps, {
    ...(request.providerUrl ? { providerUrl: request.providerUrl } : {}),
  });
  if (!revised.ok) return { status: 'failed', error: revised.error };

  request.onPhase?.('verify');
  let next = mergeRevision(original, revised.flow, revised.stepIds);
  let diff = diffFlows(original, next);
  if (isEmptyDiff(diff)) return { status: 'unchanged' };

  const snapshot = request.snapshot ?? { ...snapshotIntegrations(), ...(await lineIntegrations()) };
  const { blocked } = probeReadiness(workingSkills(next.steps.map((step) => step.type)), snapshot);
  const issues = lintGeneratedFlow(next, blocked, snapshot);
  const touched = new Set(next.steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => step.type === 'bot' && !original.steps.some((before) => before.id === step.id && sameStep(before, step)))
    .map(({ index }) => index));
  let sendsTo: AgentFlowRecipient[] = [];
  if (touched.size > 0) {
    const directory = await recipients();
    const resolved = resolveFlowRecipients(next, directory, { words, only: touched });
    next = resolved.flow;
    issues.push(...recipientBuildIssues(resolved.issues));
    sendsTo = flowRecipients(next, directory, touched);
  }
  const calendarSteps = new Set(next.steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => step.type === 'calendar' && !original.steps.some((before) => before.id === step.id && sameStep(before, step)))
    .map(({ index }) => index));
  if (calendarSteps.size > 0) {
    const calendars = await settleFlowCalendars(next, request.calendars, calendarSteps);
    next = calendars.flow;
    issues.push(...calendarBuildIssues(calendars.issues));
  }
  diff = diffFlows(original, next);
  if (isEmptyDiff(diff)) return { status: 'unchanged' };

  const paused = next.enabled && ([...diff.added, ...diff.changed].some((ref) => SENSITIVE_STEP_TYPES.has(ref.type))
    || (await request.pausesFor?.(next)) === true);
  if (paused) next = { ...next, enabled: false };

  if (request.confirm && !(await request.confirm(next, diff, sendsTo, paused))) return { status: 'declined' };
  const saved = await request.save(next);
  sendLog(`🧩 [Flow] changed "${saved.name}" — +${diff.added.length} −${diff.removed.length} ~${diff.changed.length} step(s)${paused ? ', switched off for review' : ''}`);
  return { status: 'saved', flow: saved, diff, issues, paused };
}
