import type { SkillType } from '../../../shared/types';
import { researchDepthFor } from '../../../shared/researchIntent';
import type { ResearchDepth } from '../../../shared/researchIntent';
import type { ResearchProgress } from '../../../shared/researchProgress';
import { sendLog } from '../../helpers';
import { readsOfficeSkill } from '../../office/officeCommand';
import { configForLog } from './agentAccessLog';
import type { BatchCall, SkippedCall } from './agentBatch';
import { runCall } from './agentCall';
import { NON_LATIN_LETTER } from './agentDoing';
import { TRY_ONCE_MORE, allowOneMoreTry, neverRan, settleBookkeeping } from './agentRepeatGuard';
import { researchCallContext } from './agentResearchAnswer';
import type { ResearchAnswerContext } from './agentResearchAnswer';
import type { RunSetup } from './agentRunSetup';
import { noteDepth, truncate } from './agentRunState';
import type { RunContext, RunState } from './agentRunState';
import type { AgentDecision, AgentProgress, CallResult } from './agentRunTypes';
import { AGENT_FIELD_DEFAULTS, AGENT_HELP_TOOL, describeToolSpec, isHelpTool } from './agentTools';
import { callSignature } from './callSignature';
import { LYRICS_LLM_REFUSAL, lyricsBarLlm } from './lyricsWordsGuard';
import { isRepeatForTheGate } from './mcpAction';
import type { McpServerHandle } from './mcpServerIndex';
import { describeMcpServer, describeMcpTool, findMcpServer } from './mcpTools';
import { maskSecrets } from './secretMask';

const MAX_HELP_CALLS_PER_RUN = 3;

const MAX_SKILL_READS_PER_RUN = 8;

export interface CallTurn {
  turn: number;
  mustFinish: boolean;
  timing: { modelMs: number; queuedMs?: number };
  action: AgentDecision;
  firstStep: number;
  batched: boolean;
  sequential: boolean;
  answerContext: () => ResearchAnswerContext;
  helpRefund: boolean;
}

export function toolProgress(
  tool: string,
  config: Record<string, string>,
  server: Pick<McpServerHandle, 'serverId' | 'serverName'> | undefined,
): AgentProgress {
  return {
    stage: 'tool',
    tool,
    ...(server ? { server: { id: server.serverId, name: server.serverName } } : {}),
    ...(tool === 'research' && config.depth ? { depth: config.depth } : {}),
  };
}

function researchDepth(run: RunSetup, state: RunState): ResearchDepth {
  return {
    asked: run.deepAsked,
    detail: run.detailAsked,
    deepAvailable: !state.deepUsed,
    researched: state.scratch.some((entry) => entry.tool === 'research' && !neverRan(entry.observation)),
    digAvailable: !state.digUsed,
  };
}

export function planCall(run: RunSetup, state: RunState, action: BatchCall): { label: string; config: Record<string, string> } {
  if (action.action === 'call_mcp') {
    return {
      label: `mcp:${action.name}`,
      config: { server: action.server, arguments: JSON.stringify(action.arguments) },
    };
  }
  const config = action.config ?? {};
  const tool = action.tool as SkillType;
  if ((tool === 'llm' || tool === 'research') && !(config.provider ?? '').trim()) {
    config.provider = run.providerUrl;
  }
  for (const [key, value] of Object.entries(AGENT_FIELD_DEFAULTS[tool] ?? {})) {
    if (!(config[key] ?? '').trim()) config[key] = value;
  }
  if (tool === 'research') config.depth = researchDepthFor(researchDepth(run, state), config.depth ?? '');
  return { label: tool, config };
}

export function repeatObservation(tool: string, step: number, earlier?: string): string {
  const refusal = `ERROR: You already called ${tool} with these exact arguments in step ${step}, and calling it again cannot change the result.`;
  if (earlier !== undefined) {
    return [
      `${refusal} Here it is again — use it, or change the arguments substantially, use a different tool, or finish:`,
      earlier || '(empty)',
    ].join('\n');
  }
  return [
    refusal,
    'Its result is among this turn\'s calls. Do not repeat a call: change the arguments substantially,',
    'use a different tool, or finish with what you already have.',
  ].join(' ');
}

function titleOf(run: RunSetup, written: string | undefined): { doing?: string } {
  return written && !(run.options.rejectLatinDoing && !NON_LATIN_LETTER.test(written)) ? { doing: written } : {};
}

export function skipCall({ run }: RunContext, at: CallTurn, item: SkippedCall, step: number, config: Record<string, string> = {}): CallResult {
  const { options } = run;
  const thought = step === at.firstStep ? at.action.thought : '';
  const titled = titleOf(run, step === at.firstStep ? at.action.doing : undefined);
  const observation = `ERROR: ${item.error}`;
  const notRun = item.overLimit ? { notRun: 'limit' as const } : {};
  options.onTrace?.({ kind: 'tool', turn: step, tool: item.tool, config, ...(thought ? { thought } : {}), ...titled });
  sendLog(`⏭️ [Agent] turn ${at.turn} · step ${step}: ${item.tool} not run — ${maskSecrets(item.error.replace(/^not run:\s*/, ''), false)}`);
  options.onTrace?.({ kind: 'observation', turn: step, tool: item.tool, status: 'error', preview: truncate(observation, 200), ...notRun });
  return { label: item.tool, config, thought, ...titled, observation, status: 'error', ...notRun, startedAt: Date.now(), ms: 0 };
}

export async function executeCall({ run, state, callCtx }: RunContext, at: CallTurn, call: BatchCall, step: number): Promise<CallResult> {
  const { options, mcpIndex, mcpEnabled, officeServer, ledger, toolScope } = run;
  const { turn, mustFinish, batched } = at;
  const { label: toolLabel, config: recordConfig } = planCall(run, state, call);
  noteDepth(run, state, recordConfig);
  const signature = callSignature(toolLabel, recordConfig);
  const repeatedAt = state.repeats.signatures.get(signature);
  if (repeatedAt === undefined) state.repeats.signatures.set(signature, step);
  const thought = step === at.firstStep ? at.action.thought : '';
  const titled = titleOf(run, call.doing ?? (step === at.firstStep ? at.action.doing : undefined));
  const startedAt = Date.now();

  state.toolCalls++;
  const server = call.action === 'call_mcp' ? findMcpServer(mcpIndex, call.server) : undefined;
  options.onProgress?.(toolProgress(toolLabel, recordConfig, server));
  options.onTrace?.({ kind: 'tool', turn: step, tool: toolLabel, config: recordConfig, ...(thought ? { thought } : {}), ...titled });
  sendLog(`🤖 [Agent] turn ${turn}${batched ? ` · step ${step}` : ''}: ${toolLabel} ${configForLog(toolLabel, recordConfig)}`);

  const settle = (observation: string, status: 'ok' | 'error', research?: ResearchProgress): CallResult => {
    options.onTrace?.({ kind: 'observation', turn: step, tool: toolLabel, status, preview: truncate(observation, 200) });
    return {
      label: toolLabel, config: recordConfig, thought, ...titled, observation, status, startedAt, ms: Date.now() - startedAt,
      ...(research ? { research } : {}),
    };
  };

  if (repeatedAt !== undefined && !(call.action === 'call_mcp' && isRepeatForTheGate({ ledger, runId: callCtx.runId, index: mcpIndex }, call))) {
    sendLog(`🔁 [Agent] skipped a repeat of ${toolLabel} (identical to step ${repeatedAt})`);
    const earlier = state.scratch[repeatedAt - 1];
    return settle(repeatObservation(toolLabel, repeatedAt, earlier ? earlier.deltaObservation || earlier.observation : undefined), 'error');
  }
  if (lyricsBarLlm(toolLabel, state.scratch.map((entry) => entry.tool))) {
    sendLog('🎵 [Agent] llm not run: this run already looked the song up with lyrics_find');
    return settle(LYRICS_LLM_REFUSAL, 'error');
  }
  if (call.action !== 'call_mcp' && isHelpTool(call.tool ?? '')) {
    if (state.helpCalls >= MAX_HELP_CALLS_PER_RUN) {
      return settle(`ERROR: no "${AGENT_HELP_TOOL}" look-ups left this run (limit ${MAX_HELP_CALLS_PER_RUN}). Act with the tools you already have, or finish.`, 'error');
    }
    state.helpCalls += 1;
    if (!mustFinish) {
      at.helpRefund = true;
      state.toolCalls -= 1;
    }
    const wanted = recordConfig.tool ?? '';
    const help = (mcpEnabled ? describeMcpTool(mcpIndex, wanted) : null)
      ?? (mcpEnabled ? describeMcpServer(mcpIndex, wanted, state.observationLimit) : null)
      ?? describeToolSpec(wanted, toolScope);
    return settle(help, help.startsWith('ERROR:') ? 'error' : 'ok');
  }

  if (!batched && !mustFinish && call.action === 'call_mcp' && officeServer !== undefined
    && recordConfig.server === officeServer && readsOfficeSkill(recordConfig.arguments)
    && state.skillReads < MAX_SKILL_READS_PER_RUN) {
    state.skillReads += 1;
    state.maxTurns += 1;
    state.toolCalls -= 1;
  }
  if (!batched || at.sequential) state.activeStep = step;
  const outcome = await runCall(researchCallContext(callCtx, toolLabel, recordConfig, at.answerContext()), call, recordConfig, step, signature);
  if (outcome.deferred) {
    state.toolCalls--;
    state.repeats.signatures.delete(signature);
    return {
      label: toolLabel, config: recordConfig, thought, ...titled, observation: '', status: 'ok', startedAt, ms: 0, deferred: outcome.deferred,
    };
  }
  const kept = settleBookkeeping(state.repeats, state.writes, outcome, { label: toolLabel, signature });
  const { ran } = outcome;
  if (ran) {
    if (!outcome.transientBlock) state.repeats.signatures.set(callSignature(toolLabel, ran), step);
    options.onTrace?.({ kind: 'tool', turn: step, tool: toolLabel, config: ran });
    sendLog(`✏️ [Agent] step ${step}: ${toolLabel} ran as approved on the form, not as proposed`);
  }
  const again = outcome.passing && allowOneMoreTry(state.repeats, signature);
  return {
    ...settle(again ? `${outcome.observation}\n${TRY_ONCE_MORE}` : outcome.observation, outcome.status, outcome.research),
    ...(ran ? { config: ran } : {}),
    ...(outcome.unsure ? { unsure: true } : {}),
    ...(again ? { mayRetry: true as const } : {}),
    ...kept,
    ...(outcome.write ? { write: true, landed: outcome.landed } : {}),
    ...(outcome.answer ? { answer: outcome.answer } : {}),
    ...(outcome.partial ? { partial: true } : {}),
    ...(outcome.foreign ? { foreign: true } : {}),
    ...(outcome.unsourced ? { unsourced: true } : {}),
  };
}
