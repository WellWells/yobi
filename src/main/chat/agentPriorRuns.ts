import type { AgentRunState, AgentTurnRecord } from '../../shared/types';
import { getTempChatConversation } from '../tempChat';
import { currentRecap } from '../../shared/recap';
import { mergeSnapshots } from '../flow/agent/evidenceLedger';
import type { ActionRecord, EvidenceSnapshot } from '../flow/agent/evidenceLedger';
import type { Fact } from '../flow/agent/toolContracts';
import { loadConversation } from './conversationStore';
import { loadRunState } from '../flow/agent/agentRunStore';
import type { CommandOrigin } from './commandOrigin';
import { isEphemeralDelivery } from './agentDelivery';

const PRIOR_RUNS_LIMIT = 8;

function snapshotOf(run: AgentRunState, withObservations: boolean): EvidenceSnapshot {
  return {
    facts: (run.evidence?.facts ?? []) as Fact[],
    actions: (run.evidence?.actions ?? []) as unknown as ActionRecord[],
    ...(withObservations
      ? {
          observations: run.turns
            .filter((turn) => turn.status === 'ok' && turn.observation)
            .map((turn) => `${JSON.stringify(turn.config)}\n${turn.observation}`),
        }
      : {}),
  };
}

export interface PriorRuns {
  runs: AgentRunState[];
  userWords: string;
  answers?: string;
  holdsPrivate?: boolean;
}

export async function loadPriorRuns(state: AgentRunState, origin: CommandOrigin): Promise<PriorRuns> {
  if (isEphemeralDelivery(origin)) {
    const turns = (await getTempChatConversation())?.turns ?? [];
    return {
      runs: [],
      userWords: turns.map((turn) => turn.prompt).join('\n'),
      answers: turns.map((turn) => turn.response).join('\n'),
      holdsPrivate: turns.length > 0,
    };
  }
  if (!state.conversationPath) return { runs: [], userWords: '' };
  const doc = (await loadConversation(state.conversationPath))?.doc;
  const runIds = [...new Set((doc?.turns ?? [])
    .map((turn) => turn.meta.r)
    .filter((id): id is string => Boolean(id) && id !== state.runId))].slice(-PRIOR_RUNS_LIMIT);
  const runs = await Promise.all(runIds.map((id) => loadRunState(id).catch(() => null)));
  return {
    runs: runs.filter((run): run is AgentRunState => run !== null),
    userWords: (doc?.turns ?? []).map((turn) => turn.prompt).join('\n'),
    answers: (doc?.turns ?? []).map((turn) => turn.response).join('\n'),
    ...((doc?.turns ?? []).some((turn) => turn.meta.a?.length) ? { holdsPrivate: true } : {}),
  };
}

export async function conversationRecap(state: AgentRunState, origin: CommandOrigin): Promise<string | undefined> {
  const doc = isEphemeralDelivery(origin)
    ? await getTempChatConversation()
    : state.conversationPath ? (await loadConversation(state.conversationPath))?.doc : null;
  return doc ? currentRecap(doc)?.text : undefined;
}

type PriorStep = Pick<AgentTurnRecord, 'tool' | 'config' | 'observation'>;

export const PRIVATE_STEP: PriorStep = { tool: 'file_read', config: {}, observation: '' };

export function stepsOfRun(run: AgentRunState): PriorStep[] {
  const own = run.turns.flatMap((turn) => [...(turn.subagentSteps ?? []).map(({ tool }) => ({ tool, config: {}, observation: '' })), turn]);
  return run.attachments?.length ? [PRIVATE_STEP, ...own] : own;
}

export function priorEvidenceOf(prior: PriorRuns, state: AgentRunState): EvidenceSnapshot | undefined {
  const snapshots: EvidenceSnapshot[] = prior.runs.map((run) => snapshotOf(run, true));
  if (prior.userWords) snapshots.push({ facts: [], actions: [], userWords: prior.userWords });
  if (state.evidence) snapshots.push(snapshotOf(state, false));
  return snapshots.length > 0 ? mergeSnapshots(snapshots) : undefined;
}
