import type {
  AgentFlowRecipient, FlowAssessment, FlowBuildEvent, FlowBuildFailureReason, FlowBuildOutcome, FlowBuildPhase,
  FlowBuildReport, FlowDefinition, SkillType,
} from '../../shared/types';
import { SKILL_TYPES, withClarifications } from '../../shared/flowSkillSchema';
import type { FlowClarification } from '../../shared/flowSkillSchema';
import { flowRecipients, resolveFlowRecipients } from '../../shared/botRecipients';
import type { RecipientDirectory } from '../../shared/botRecipients';
import { withRecipientQuestion } from '../../shared/botRecipientQuestion';
import type { RecipientWording } from '../../shared/botRecipientQuestion';
import { lazyRecipients, recipientWording } from './botRecipientDirectory';
import { assessFlowSupport, generateFlowDefinition } from './flowGenerator';
import { calendarBuildIssues, lintGeneratedFlow, recipientBuildIssues } from './flowLint';
import { settleFlowCalendars } from './flowCalendars';
import type { CalendarLookup } from '../calendar/calendarStore';
import { lineIntegrations, probeReadiness, snapshotIntegrations } from './flowReadiness';
import type { IntegrationSnapshot } from './flowReadiness';
import { sendLog } from '../helpers';
import { getProviderLabel } from '../providers';
import type { FlowExecutorDeps } from './types';

const KNOWN_SKILLS = new Set<string>(SKILL_TYPES);

function asSkillTypes(names: readonly string[]): SkillType[] {
  return names.filter((name): name is SkillType => KNOWN_SKILLS.has(name));
}

export const BUILD_DECLINED = 'declined';

export interface FlowBuildRequest {
  goal: string;
  deps: FlowExecutorDeps;
  save: (flow: FlowDefinition) => Promise<FlowDefinition>;
  answers?: readonly FlowClarification[];
  assessed?: FlowAssessment;
  askUser?: boolean;
  providerUrl?: string;
  emit?: (event: FlowBuildEvent) => void;
  confirm?: (flow: FlowDefinition, recipients: AgentFlowRecipient[]) => Promise<boolean>;
  snapshot?: IntegrationSnapshot;
  recipients?: RecipientDirectory;
  calendars?: (ref: string) => CalendarLookup;
  words?: string;
  wording?: RecipientWording;
}

function failure(
  emit: ((event: FlowBuildEvent) => void) | undefined,
  phase: FlowBuildPhase,
  error: string,
  reason?: FlowBuildFailureReason,
): FlowBuildOutcome {
  const why = reason ? { reason } : {};
  emit?.({ kind: 'phase', phase, status: 'failed', ...(reason ? {} : { detail: error }) });
  emit?.({ kind: 'failed', phase, error, ...why });
  return { status: 'failed', phase, error, ...why };
}

export async function runFlowBuild(request: FlowBuildRequest): Promise<FlowBuildOutcome> {
  const { deps, emit, save } = request;
  const goal = withClarifications(request.goal, request.answers ?? []);
  if (!goal.trim()) return failure(emit, 'understand', 'Empty description');
  const words = request.words ?? goal;
  const recipients = lazyRecipients(request.recipients);

  let assessment = request.assessed;
  if (!assessment) {
    emit?.({ kind: 'phase', phase: 'understand', status: 'active' });
    const assessed = await assessFlowSupport(goal, deps, {
      ...(request.providerUrl ? { providerUrl: request.providerUrl } : {}),
      onProvider: (resolved) => emit?.({ kind: 'provider', label: getProviderLabel(resolved) }),
      onAttempt: (attempt) => {
        if (attempt > 1) emit?.({ kind: 'phase', phase: 'understand', status: 'active', detail: 'repair' });
      },
    });
    if (!assessed.ok) return failure(emit, 'understand', assessed.error, assessed.reason);
    assessment = assessed.assessment;
    if (assessment.skills.includes('bot')) {
      assessment = withRecipientQuestion(assessment, words, await recipients(), request.wording ?? recipientWording());
    }
  }
  emit?.({ kind: 'phase', phase: 'understand', status: 'done' });

  if (assessment.verdict === 'none') {
    return failure(emit, 'understand', assessment.gaps[0] ?? 'No Yobi skill can carry out this request');
  }

  if (request.askUser && assessment.questions.length > 0) {
    sendLog(`❓ [Flow] Needs ${assessment.questions.length} answer(s) before building`);
    emit?.({ kind: 'questions', questions: assessment.questions });
    return { status: 'questions', questions: assessment.questions };
  }

  emit?.({ kind: 'phase', phase: 'discover', status: 'active' });
  const skills = asSkillTypes(assessment.skills);
  const snapshot = request.snapshot ?? { ...snapshotIntegrations(), ...(await lineIntegrations()) };
  const { blocked } = probeReadiness(skills, snapshot);
  emit?.({ kind: 'tools', skills, blocked });
  emit?.({ kind: 'phase', phase: 'discover', status: 'done' });

  emit?.({ kind: 'phase', phase: 'plan', status: 'active' });
  emit?.({ kind: 'outline', outline: assessment.outline });
  emit?.({ kind: 'phase', phase: 'plan', status: 'done' });

  emit?.({ kind: 'phase', phase: 'build', status: 'active' });
  const generated = await generateFlowDefinition(goal, deps, {
    ...(request.providerUrl ? { providerUrl: request.providerUrl } : {}),
    preselected: assessment.skills,
    triggerHint: assessment.trigger,
    onAttempt: (attempt) => {
      if (attempt > 1) emit?.({ kind: 'phase', phase: 'build', status: 'active', detail: 'repair' });
    },
  });
  if (!generated.ok) return failure(emit, 'build', generated.error, generated.reason);
  emit?.({ kind: 'phase', phase: 'build', status: 'done' });

  emit?.({ kind: 'phase', phase: 'verify', status: 'active' });
  let flow = generated.flow;
  const issues = lintGeneratedFlow(flow, blocked, snapshot);
  let sendsTo: AgentFlowRecipient[] = [];
  if (flow.steps.some((step) => step.type === 'bot')) {
    const directory = await recipients();
    const resolved = resolveFlowRecipients(flow, directory, { words });
    flow = resolved.flow;
    issues.push(...recipientBuildIssues(resolved.issues));
    sendsTo = flowRecipients(flow, directory);
  }
  const calendars = await settleFlowCalendars(flow, request.calendars);
  flow = calendars.flow;
  issues.push(...calendarBuildIssues(calendars.issues));
  const report: FlowBuildReport = {
    skills,
    steps: flow.steps.length,
    trigger: flow.trigger.type,
    issues,
    gaps: assessment.gaps,
  };
  emit?.({ kind: 'phase', phase: 'verify', status: 'done' });

  if (request.confirm && !(await request.confirm(flow, sendsTo))) {
    return failure(emit, 'verify', BUILD_DECLINED);
  }

  try {
    const saved = await save(flow);
    sendLog(`🧩 [Flow] built "${saved.name}" — ${report.steps} steps, ${issues.length} issue(s) to check`);
    emit?.({ kind: 'done', report, flowName: saved.name });
    return { status: 'created', flow: saved, report };
  } catch (err) {
    return failure(emit, 'verify', err instanceof Error ? err.message : String(err));
  }
}
