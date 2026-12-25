import { isByokTargetUrl } from '../../../shared/types';
import { sendLog } from '../../helpers';
import { validateBatchAction } from './agentBatch';
import type { RunContext } from './agentRunState';
import type { AgentDecision } from './agentRunTypes';
import { validateAgentAction } from './agentTools';
import type { AskGate } from './agentTools';
import { toolWrittenAsAction } from './looseCalls';
import { toolNames } from './agentToolScope';
import { connectorCallFor, connectorHintFor, validateMcpAction } from './mcpTools';
import { isOnlyMemoryEntries, MEMORY_ECHO_ERROR } from './memoryEcho';
import { unseenFileError, unseenFileInAnswer } from './siteMadeFile';
import type { Validation } from './structuredLlm';

function parseDecision({ run, state }: RunContext, allowAsk: AskGate, json: unknown): Validation<AgentDecision> {
  const { options, batchGrammar, toolScope, mcpIndex, mcpEnabled } = run;
  const written = json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, unknown> : null;
  const named = written && toolWrittenAsAction(written);
  const isTool = named && (toolNames(toolScope).includes(String(named.tool)) || (mcpEnabled && connectorCallFor(mcpIndex, named) !== undefined));
  const obj = isTool ? named : written;
  if (batchGrammar && obj?.action === 'call_tools') {
    return validateBatchAction(obj, {
      scope: toolScope, mcpIndex: mcpEnabled ? mcpIndex : null, delegateBatch: run.delegateBatch, ...(options.unattended ? { unattended: true } : {}),
    });
  }
  if (mcpEnabled && obj?.action === 'call_mcp') return validateMcpAction(obj, mcpIndex);
  const checked = validateAgentAction(obj ?? json, allowAsk, toolScope, [...state.deliverables.keys()], batchGrammar);
  if (checked.ok || !mcpEnabled || obj?.action !== 'call_tool') return checked;
  const rerouted = connectorCallFor(mcpIndex, obj);
  if (rerouted) {
    const asMcp = validateMcpAction(rerouted, mcpIndex);
    if (asMcp.ok) sendLog(`🧭 [Agent] "${String(obj.tool)}" written as a built-in tool: taken as the connector call ${asMcp.value.server}:${asMcp.value.name}`);
    return asMcp;
  }
  const hint = connectorHintFor(mcpIndex, obj);
  return hint ? { ok: false, error: hint } : checked;
}

export function decisionValidator(
  ctx: RunContext,
  intentOpen: () => boolean,
): (allowAsk: AskGate) => (json: unknown) => Validation<AgentDecision> {
  const { run, state, callCtx } = ctx;
  const { options } = run;
  let intentReasked = false;
  const changesCanRun = !options.unattended || options.connectorApproval !== undefined;
  const missesIntent = (decision: AgentDecision): boolean => run.changeTools && changesCanRun && intentOpen() && !intentReasked
    && callCtx.intent() === null && decision.intent === undefined && state.plan.steps.length === 0 && state.scratch.length === 0
    && (decision.action === 'call_mcp' || decision.action === 'call_tools');
  let unseenFileAsked = isByokTargetUrl(run.providerUrl);
  let memoryEchoAsked = false;
  const unseenFinishFile = (decision: AgentDecision): string | undefined => {
    if (unseenFileAsked || decision.action !== 'finish') return undefined;
    const evidence = [run.trimmedGoal, run.history, ...state.scratch.flatMap((entry) => [JSON.stringify(entry.config), entry.observation])];
    return unseenFileInAnswer(`${decision.title ?? ''}\n${decision.content}`, evidence);
  };
  return (allowAsk) => (json) => {
    const parsed = parseDecision(ctx, allowAsk, json);
    const unseen = parsed.ok && parsed.value ? unseenFinishFile(parsed.value) : undefined;
    if (unseen !== undefined && parsed.ok) {
      unseenFileAsked = true;
      return { ok: false, error: unseenFileError(unseen), otherwise: parsed.value };
    }
    if (parsed.ok && parsed.value?.action === 'finish' && !memoryEchoAsked && isOnlyMemoryEntries(parsed.value.content ?? '')) {
      memoryEchoAsked = true;
      return { ok: false, error: MEMORY_ECHO_ERROR, otherwise: parsed.value };
    }
    if (!parsed.ok || !parsed.value || !missesIntent(parsed.value)) return parsed;
    intentReasked = true;
    return { ok: false, error: 'This first action must also include "intent": {"change": [...], "content": ...}, as the rules say.', otherwise: parsed.value };
  };
}
