import { sendLog } from '../../helpers';
import { permitsTool } from './agentAccess';
import { configForLog, disabledReason, logAccess, markAnswer, withPermissionCall } from './agentAccessLog';
import type { BatchCall } from './agentBatch';
import { runCall, shellInterpreter, shellTrustContext } from './agentCall';
import type { CallContext } from './agentCall';
import { planCall, toolProgress } from './agentCallStep';
import { commitHeldFlow, isPendingFlow } from './agentFlowHold';
import { settleBookkeeping } from './agentRepeatGuard';
import { addStep, noteConnectorUse, noteDepth, truncate } from './agentRunState';
import type { RunContext } from './agentRunState';
import { scopeHasFlowTools } from './agentTools';
import { callKey, callSignature } from './callSignature';
import { findMcpServer } from './mcpTools';
import {
  CONNECTOR_CHANGE_NO_LONGER_ALLOWED, FLOW_SAVE_NO_LONGER_ALLOWED, SHELL_NO_LONGER_ALLOWED, connectorApprovalOf,
  declinedConnectorObservation, declinedFlowObservation, declinedShellObservation, isFlowApproval, isShellAlwaysApproved,
  isShellApproved, shellApprovalOf,
} from './shellApproval';
import { shellTrustFor } from './shellTrust';

interface ApprovedCall {
  call: BatchCall;
  turn: number;
  approvedInChat: boolean;
  execute?: () => Promise<{ observation: string; status: 'ok' | 'error'; write: boolean; landed: boolean; ran?: undefined; unsure?: undefined }>;
  standsFor?: string;
}

async function runApproved(
  { run, state, callCtx }: RunContext,
  { call, turn, approvedInChat, execute, standsFor }: ApprovedCall,
): Promise<void> {
  const { options } = run;
  const step = state.scratch.length + 1;
  state.activeStep = step;
  const { label, config } = planCall(run, state, call);
  noteDepth(run, state, config);
  const signature = callSignature(label, config);
  const startedAt = Date.now();
  const doing = options.resumeFrom?.at(-1)?.doing;
  const titled = doing ? { doing } : {};
  state.toolCalls++;
  const server = call.action === 'call_mcp' ? findMcpServer(run.mcpIndex, call.server) : undefined;
  options.onProgress?.(toolProgress(label, config, server));
  options.onTrace?.({ kind: 'tool', turn: step, tool: label, config, ...titled });
  sendLog(`🤖 [Agent] running the approved ${label} ${configForLog(label, config)}`);
  const approvedCtx: CallContext = approvedInChat
    ? {
      ...callCtx, deferShell: undefined, deferChanges: false, askUser: async (request) => { markAnswer(request, 'chat'); return true; },
      ...(standsFor ? { approvedStandsFor: standsFor } : {}),
    }
    : callCtx;
  const result = execute
    ? await withPermissionCall(label, step, execute, step - 1)
    : await runCall(approvedCtx, call, config, step, signature, step - 1);
  const { ran } = result;
  const filed = ran ?? config;
  if (result.status === 'ok' || (result.unsure && call.action !== 'call_mcp')) {
    state.repeats.signatures.set(signature, step);
    state.repeats.signatures.set(callSignature(label, filed), step);
  }
  const kept = settleBookkeeping(state.repeats, state.writes, result, { label, signature });
  noteConnectorUse(run, state, { label, config: filed, status: result.status });
  if (ran) options.onTrace?.({ kind: 'tool', turn: step, tool: label, config: ran, ...titled });
  options.onTrace?.({ kind: 'observation', turn: step, tool: label, status: result.status, preview: truncate(result.observation, 200) });
  const stored = addStep(state, { thought: '', tool: label, config: filed, observation: result.observation });
  options.onTurn?.({
    index: step,
    turn,
    thought: '',
    ...titled,
    tool: label,
    config: filed,
    callKey: callKey(label, filed),
    observation: stored,
    status: result.status,
    ...kept,
    at: new Date(startedAt).toISOString(),
    toolMs: Date.now() - startedAt,
  });
}

async function grantAlwaysAllow({ run: { options }, callCtx }: RunContext, config: Record<string, string>): Promise<void> {
  if (!options.onShellAlwaysAllow || !callCtx.trustedShell) {
    sendLog('🔒 [Agent] "always allow" was picked, but this chat may no longer grant it — running the command once');
    return;
  }
  const trust = await shellTrustFor(config.command ?? '', shellInterpreter(config), shellTrustContext(callCtx));
  if (!trust || trust.keys.length === 0) {
    sendLog(`🔒 [Agent] "always allow" was picked, but ${trust?.oneTimeAction ? `"${trust.oneTimeAction}" is asked every time` : 'the command can no longer be vouched for'} — running it once`);
    return;
  }
  options.onShellAlwaysAllow(trust.keys);
}

export async function resumeAnswered(ctx: RunContext, turn: number): Promise<void> {
  const { run, state, callCtx } = ctx;
  const { options, toolScope, mcpIndex, mcpRegistry } = run;
  const lastResumed = state.scratch[state.scratch.length - 1];
  const pendingShell = lastResumed?.observation ? shellApprovalOf(lastResumed) : null;
  const pendingChange = lastResumed?.observation ? connectorApprovalOf(lastResumed) : null;
  const flowAnswered = Boolean(lastResumed?.observation) && lastResumed !== undefined && isFlowApproval(lastResumed);
  if (lastResumed && flowAnswered) {
    const pending = isPendingFlow(options.pendingFlow) ? options.pendingFlow : null;
    const held = { via: 'chat', operation: 'save', tool: pending ? (pending.mode === 'build' ? 'build_flow' : 'edit_flow') : 'flow', step: state.scratch.length } as const;
    options.onPendingFlow?.(undefined);
    if (!isShellApproved(lastResumed)) {
      logAccess('flow', 'unapproved', held);
      sendLog('🔒 [Agent] the user did not approve saving the flow');
      lastResumed.observation = declinedFlowObservation(lastResumed.observation);
    } else if (!pending || !options.flowApproval || !scopeHasFlowTools(toolScope) || !permitsTool('build_flow')) {
      logAccess('flow', !pending ? 'unavailable' : permitsTool('build_flow') ? 'account' : disabledReason(), held);
      sendLog('🔒 [Agent] an approved flow was not saved: this run may no longer save flows from the chat');
      lastResumed.observation = `${lastResumed.observation}\n${FLOW_SAVE_NO_LONGER_ALLOWED}`;
    } else {
      const tool = pending.mode === 'build' ? 'build_flow' : 'edit_flow';
      await runApproved(ctx, {
        call: { thought: '', action: 'call_tool', tool, config: { flow: pending.flow.name } },
        turn,
        approvedInChat: true,
        execute: async () => {
          logAccess('flow', 'allowed', { via: 'chat', operation: 'save' });
          const saved = await commitHeldFlow(pending, callCtx.builtins);
          return { ...saved, write: true, landed: saved.status === 'ok' };
        },
      });
    }
  } else if (lastResumed && pendingShell) {
    const held = { via: 'chat', step: state.scratch.length, tool: 'shell' } as const;
    const always = isShellAlwaysApproved(lastResumed);
    if (!always && !isShellApproved(lastResumed)) {
      logAccess('shell', 'unapproved', held);
      sendLog('🔒 [Agent] the user did not approve the shell command');
      lastResumed.observation = declinedShellObservation(lastResumed.observation);
    } else if (!toolScope.skills.includes('shell') || !permitsTool('shell')) {
      logAccess('shell', permitsTool('shell') ? 'account' : disabledReason('shell'), held);
      sendLog('🔒 [Agent] an approved shell command did not run: shell is no longer in this run\'s scope');
      lastResumed.observation = `${lastResumed.observation}\n${SHELL_NO_LONGER_ALLOWED}`;
    } else {
      const config = { command: pendingShell.command, ...(pendingShell.shell ? { shell: pendingShell.shell } : {}) };
      if (always) await grantAlwaysAllow(ctx, config);
      await runApproved(ctx, {
        call: { thought: '', action: 'call_tool', tool: 'shell', config }, turn, approvedInChat: options.shellApproval !== undefined,
      });
    }
  } else if (lastResumed && pendingChange) {
    const handle = mcpIndex.handles.find((server) => server.serverId === pendingChange.serverId);
    const available = mcpRegistry && handle?.tools.some((tool) => tool.name === pendingChange.name);
    const change = { via: 'chat', step: state.scratch.length, connector: pendingChange.serverId, tool: `mcp:${pendingChange.name}` } as const;
    if (!isShellApproved(lastResumed)) {
      logAccess('connector', 'unapproved', change);
      sendLog('🔒 [Agent] the user did not approve the connector change');
      lastResumed.observation = declinedConnectorObservation(lastResumed.observation);
    } else if (
      !handle || !available
      || (options.connectorApprovalServers !== undefined && !options.connectorApprovalServers.includes(pendingChange.serverId))
    ) {
      logAccess('connector', available ? 'account' : 'unavailable', change);
      sendLog('🔒 [Agent] an approved connector change was not made: the connector is no longer in this run\'s reach');
      lastResumed.observation = `${lastResumed.observation}\n${CONNECTOR_CHANGE_NO_LONGER_ALLOWED}`;
    } else {
      await runApproved(ctx, {
        call: { thought: '', action: 'call_mcp', server: handle.handle, name: pendingChange.name, arguments: pendingChange.arguments },
        turn,
        approvedInChat: options.connectorApproval !== undefined,
        standsFor: pendingChange.standsFor,
      });
    }
  }
}
