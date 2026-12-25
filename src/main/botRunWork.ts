import type { BotConnectorRights, BotRights } from '../shared/botPermissions';
import type { AgentRunState, QueueTaskItem } from '../shared/types';
import type { BotWork, BotWorkCheck } from './botChat/botWork';
import { botRunConnectorScope } from './botPermissions/runGrants';
import type { RunApprovals } from './botPermissions/runScope';
import type { AgentRunOutcome } from './chat/agentRunRequest';
import { changesMade } from './chat/agentRunText';
import type { FlowManager } from './flow';
import { connectorApprovalOf } from './flow/agent/shellApproval';
import { t } from './i18n';

function stillHolds(had: BotConnectorRights | undefined, now: BotConnectorRights): boolean {
  if (!had || had === 'none' || now === 'all') return true;
  return had !== 'all' && had.every((id) => now.includes(id));
}

export function needsOfRun(state: AgentRunState, approvals: RunApprovals): BotWorkCheck {
  const full = state.botScope === 'agent';
  const had = state.botGrants;
  return ({ rights, owner, flowAdmin }) => rights.chat
    && (!full || rights.agent)
    && (had?.web !== true || rights.web)
    && (had?.local !== true || rights.local)
    && (!full || had?.shell !== true || rights.shell)
    && (!full || stillHolds(had?.knowledge, rights.knowledge))
    && (!approvals.connectorChanges || owner)
    && (!approvals.flows || (flowAdmin && (!approvals.flows.owner || owner)));
}

function lostConnector(state: AgentRunState, now: BotRights, id: string): boolean {
  const reaches = (scope: ReturnType<typeof botRunConnectorScope>): boolean => (
    (!scope.allowed || scope.allowed.includes(id)) && !scope.denied?.includes(id)
  );
  return reaches(botRunConnectorScope(state.botGrants)) && !reaches(botRunConnectorScope(now));
}

export function withdrawnConnectors(work: BotWork, state: AgentRunState): (serverId: string) => boolean {
  return (id) => {
    const now = work.standing()?.rights;
    return now !== undefined && lostConnector(state, now, id);
  };
}

export function needsOfApproval(state: AgentRunState, approvals: RunApprovals): BotWorkCheck {
  const run = needsOfRun(state, approvals);
  const asked = state.turns.at(-1);
  const change = asked ? connectorApprovalOf(asked) : null;
  return (now) => run(now) && !(change && lostConnector(state, now.rights, change.serverId));
}

export async function runUntilEnded<T>(
  work: BotWork,
  flowManager: FlowManager | undefined,
  isQueued: (item: QueueTaskItem) => boolean,
  start: () => Promise<T>,
  stop?: () => void,
): Promise<T | null> {
  if (work.ended()) return null;
  const result = start();
  const end = (): void => {
    stop?.();
    const item = flowManager?.getPendingQueueItems().find(isQueued);
    if (item) flowManager?.cancelQueuedTask(item.id);
  };
  work.signal.addEventListener('abort', end, { once: true });
  try {
    return await result;
  } finally {
    work.signal.removeEventListener('abort', end);
  }
}

function changesOfRun(outcome: AgentRunOutcome | null, state: AgentRunState, strings: Record<string, string>): string[] {
  if (outcome?.success) return changesMade(state.evidence?.actions, strings);
  return outcome?.madeChanges ? (outcome.error ?? '').split('\n').slice(1) : [];
}

export function endedText(
  work: BotWork,
  strings: Record<string, string>,
  run?: { outcome: AgentRunOutcome | null; state: AgentRunState },
): { text: string; changed: boolean } | null {
  const how = work.ended();
  if (!how) return null;
  const changes = run ? changesOfRun(run.outcome, run.state, strings) : [];
  const said = how === 'revoked' ? t(strings, 'bot.stop.rightsChanged') : t(strings, 'agent.error.cancelled');
  return { text: [said, ...changes].join('\n'), changed: changes.length > 0 };
}

export function changesText(
  outcome: AgentRunOutcome | null,
  state: AgentRunState,
  strings: Record<string, string>,
): string | undefined {
  const changes = changesOfRun(outcome, state, strings);
  return changes.length > 0 ? [t(strings, 'agent.error.cancelled'), ...changes].join('\n') : undefined;
}
