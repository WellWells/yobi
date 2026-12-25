import { checkFlowSave } from './agentAccessLog';
import type { AgentFlowRecipient, AgentPendingFlowHold, AgentStageLabel, FlowDefinition } from '../../../shared/types';
import type { RecipientDirectory } from '../../../shared/botRecipients';
import { resolveEditTarget, runFlowEdit } from '../flowEdit';
import type { FlowEditOutcome } from '../flowEdit';
import type { EditTarget, FlowRef } from '../flowEdit';
import type { FlowExecutorDeps } from '../types';
import { sendLog } from '../../helpers';
import { describeSavedEdit, fileStepsOutsideSandbox, holdingSave, ownerOnlyReason, sensitiveTypesOf } from './agentFlowShared';
import { sameStep } from '../flowRevision';
import { normalizeFlowName } from '../flowQuery';
import { REDIRECTED_CHANGE, wentRedirected } from './confirmUnanswered';
import type { FlowHold, FlowSaveRequest, FlowWriteConfirmRequest } from './agentFlowShared';

export interface FlowEditToolContext {
  deps: FlowExecutorDeps;
  providerUrl: string;
  listFlows?: () => readonly FlowDefinition[];
  replaceFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  recentFlows: FlowRef[];
  words: string;
  recipients?: RecipientDirectory;
  confirm?: (request: FlowWriteConfirmRequest) => Promise<boolean>;
  hold?: FlowHold;
  onStage?: (label: AgentStageLabel) => void;
}

export interface FlowToolOutcome {
  observation: string;
  status: 'ok' | 'error';
  deferred?: FlowSaveRequest;
}

const PHASE_STAGE = { understand: 'analyzing', build: 'building', verify: 'verifying' } as const;


export function targetError(query: string, target: Exclude<EditTarget, { kind: 'found' }>, tool = 'edit_flow'): string {
  if (target.candidates.length === 0) {
    return 'ERROR: The user has no saved flows yet. Build one with "build_flow" instead.';
  }
  const lead = target.kind === 'ambiguous'
    ? `"${query}" fits more than one flow.`
    : query ? `No flow is called "${query}".` : 'No flow was made or changed earlier in this conversation, so which one is meant is unclear.';
  const listed = choiceLabels(target.candidates).map(({ label, id }) => `"${label}" = ${id}`).join(', ');
  return `ERROR: ${lead} Ask the user which one with "ask_user", offering these labels as choices (never the ids): ${listed}. Then call "${tool}" again with the chosen flow's id in "flow": a name can be another flow's id, or shared.`;
}

function choiceLabels(candidates: readonly FlowDefinition[]): Array<{ label: string; id: string }> {
  const sameName = (flow: FlowDefinition) => candidates.filter((other) => normalizeFlowName(other.name) === normalizeFlowName(flow.name)).length > 1;
  const labels = candidates.map((flow) => ({
    id: flow.id,
    label: sameName(flow) ? `${flow.name} (${flow.enabled ? 'on' : 'off'}, changed ${(flow.updatedAt ?? '').slice(0, 10)})` : flow.name,
  }));
  return labels.map((entry, index) => {
    const same = labels.filter((other) => other.label === entry.label);
    return same.length > 1 ? { ...entry, label: `${entry.label} #${same.indexOf(labels[index]!) + 1}` } : entry;
  });
}

function heldEdit(original: FlowDefinition, outcome: Extract<FlowEditOutcome, { status: 'saved' }>, hold: FlowHold, recipients: AgentFlowRecipient[]): FlowSaveRequest {
  const { diff } = outcome;
  const actsOnComputer = sensitiveTypesOf([...diff.added, ...diff.changed].map((ref) => ref.type)).length > 0;
  const ownerPause = !actsOnComputer && (outcome.paused || outcome.flow.enabled) ? ownerOnlyReason(outcome.flow, hold) : undefined;
  const flow = ownerPause && outcome.flow.enabled ? { ...outcome.flow, enabled: false } : outcome.flow;
  const off: AgentPendingFlowHold | undefined = ownerPause ?? (outcome.paused ? 'sensitive' : undefined);
  sendLog(`🧩 [Agent] holding the change to "${flow.name}" for the user's answer in the chat`);
  return {
    kind: 'flowSave',
    pending: {
      mode: 'edit',
      flow,
      issues: outcome.issues,
      baseUpdatedAt: original.updatedAt,
      diff: {
        added: diff.added, removed: diff.removed, changed: diff.changed, trigger: diff.trigger,
        ...(diff.renamedFrom ? { renamedFrom: diff.renamedFrom } : {}),
      },
      ...(off ? { off, paused: true } : {}),
    },
    recipients,
    sensitiveTypes: sensitiveTypesOf([...diff.added, ...diff.changed].map((ref) => ref.type)),
  };
}

export async function runEditFlowTool(config: Record<string, string>, ctx: FlowEditToolContext): Promise<FlowToolOutcome> {
  const change = (config.change ?? '').trim();
  if (!change) return { observation: 'ERROR: "change" is required.', status: 'error' };
  if (!ctx.listFlows || !ctx.replaceFlow) {
    return { observation: 'ERROR: This run cannot change saved flows. Tell the user they can change it in the flow editor.', status: 'error' };
  }
  const query = (config.flow ?? '').trim();
  const target = resolveEditTarget(query, ctx.listFlows(), ctx.recentFlows);
  if (target.kind !== 'found') return { observation: targetError(query, target), status: 'error' };

  const original = target.flow;
  const holding = ctx.hold ? holdingSave() : null;
  let heldRecipients: AgentFlowRecipient[] = [];
  let asked: FlowWriteConfirmRequest | undefined;
  const outcome = await runFlowEdit({
    flow: original,
    change,
    deps: ctx.deps,
    save: holding?.save ?? ctx.replaceFlow,
    words: ctx.words,
    ...(ctx.providerUrl ? { providerUrl: ctx.providerUrl } : {}),
    ...(ctx.recipients ? { recipients: ctx.recipients } : {}),
    onPhase: (phase) => ctx.onStage?.(PHASE_STAGE[phase]),
    pausesFor: (next) => fileStepsOutsideSandbox(next.steps.filter((step) => !original.steps.some((before) => before.id === step.id && sameStep(before, step)))),
    confirm: async (next, diff, recipients, paused) => {
      if (holding) {
        heldRecipients = recipients;
        return true;
      }
      if (!ctx.confirm) return checkFlowSave('edit_flow');
      ctx.onStage?.('confirming');
      asked = {
        kind: 'flow',
        flowName: next.name,
        stepTypes: next.steps.map((step) => String(step.type)),
        ...(recipients.length > 0 ? { recipients } : {}),
        sensitiveTypes: sensitiveTypesOf([...diff.added, ...diff.changed].map((ref) => ref.type)),
        edit: {
          added: diff.added,
          removed: diff.removed,
          changed: diff.changed,
          ...(diff.renamedFrom ? { renamedFrom: diff.renamedFrom } : {}),
          trigger: diff.trigger,
          enabled: next.enabled,
          ...(paused ? { paused } : {}),
        },
      };
      return checkFlowSave('edit_flow', asked, await ctx.confirm(asked));
    },
  });

  switch (outcome.status) {
    case 'questions': {
      const list = outcome.questions.map((question, index) => `${index + 1}. ${question}`).join(' ');
      return {
        observation: `ERROR: Before "${original.name}" can be changed: ${list} Ask the user with "ask_user" and wait for their answer, then call "edit_flow" again with it in "change". Do not choose for them.`,
        status: 'error',
      };
    }
    case 'unchanged':
      return { observation: 'ERROR: The revised flow came out the same as the saved one, so nothing was saved. Ask the user what exactly should change.', status: 'error' };
    case 'declined':
      if (asked && wentRedirected(asked)) return { observation: REDIRECTED_CHANGE, status: 'error' };
      return { observation: 'ERROR: The user declined these changes. Do not retry — ask what they want changed instead, or finish.', status: 'error' };
    case 'failed':
      return { observation: `ERROR: ${outcome.error}`, status: 'error' };
    case 'saved':
      if (holding && ctx.hold) return { observation: '', status: 'ok', deferred: heldEdit(original, outcome, ctx.hold, heldRecipients) };
      ctx.recentFlows.push({ id: outcome.flow.id, name: outcome.flow.name });
      sendLog(`🧩 [Agent] changed flow "${outcome.flow.name}"`);
      return { observation: describeSavedEdit(outcome.flow, outcome.diff, outcome.issues, outcome.paused), status: 'ok' };
  }
}
