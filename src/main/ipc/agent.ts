import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import { IPC } from '../../shared/types';
import type { AgentCommandResult, AgentRunState, AgentRunSummary } from '../../shared/types';
import { config } from '../config';
import { resolveMcpCommandName } from '../../shared/mcpCommand';
import { BUILTIN_AGENT_COMMAND } from '../../shared/types';
import { findBuiltinConnector } from '../../shared/builtinConnectors';
import { readKnowledgeFileScope, splitKnowledgeIds } from '../../shared/knowledgeBase';

function configuredKnowledgeIds(ids: readonly string[]): string[] {
  return ids.filter((id) => config.knowledgeBases.some((kb) => kb.id === id));
}
import { loadLanguageData, t } from '../i18n';
import { cancelAllAgentConfirms, redirectAgentConfirms } from '../chat/agentConfirmBridge';
import { postNote, takeBackNotes } from '../flow/agent/runNotes';
import { executeAgentRun } from '../chat/agentCommand';
import { mergeConversationThread } from '../chat/conversationStore';
import { keepFailedTurn } from '../chat/failedTurns';
import { keepQuestionAtQuit } from '../chat/unansweredAtQuit';
import { listOutputFiles } from '../files';
import { normalizeAiUrl, sendLog, sendToRenderer } from '../helpers';
import { discardEmptyConversation } from '../output';
import { isTempChatMode } from '../tempChat';
import { clearTrustedShellCommands, removeTrustedShellCommand, trustedShellCommands } from '../chat/trustedCommands';
import type { TrustedCommand } from '../../shared/trustedCommands';
import {
  abortRun,
  applyAnswer,
  deleteRunState,
  dropUnansweredAsk,
  isBotRun,
  listInterruptedRuns,
  listResumableRuns,
  loadRunState,
  pruneOldRuns,
  readRunConnectors,
  runHasEnded,
  saveRunState,
} from '../flow/agent/agentRunStore';
import type { IpcContext } from './context';

const takenBackRuns = new Set<string>();

interface AskedRun {
  conversationPath?: string | undefined;
  conversationId?: string | undefined;
  prompt: string;
  runId?: string;
  command?: string;
  attachments?: readonly string[] | undefined;
  again?: boolean;
}

function askedOf(state: AgentRunState, prompt: string, again = false): AskedRun {
  return {
    conversationPath: state.conversationPath,
    conversationId: state.conversationId,
    prompt,
    runId: state.runId,
    command: state.mcpCommandName?.trim() || BUILTIN_AGENT_COMMAND,
    attachments: state.attachments,
    again,
  };
}

async function settleUnanswered(result: AgentCommandResult, asked: AskedRun): Promise<AgentCommandResult> {
  const takenBack = asked.runId ? takenBackRuns.delete(asked.runId) : false;
  if (result.success || !asked.conversationPath || isTempChatMode()) return result;
  if (takenBack) {
    if (await discardEmptyConversation(asked.conversationPath, asked.runId)) sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
    return result;
  }
  const kept = await keepFailedTurn({
    conversationPath: asked.conversationPath,
    ...(asked.conversationId ? { conversationId: asked.conversationId } : {}),
    prompt: asked.prompt,
    error: result.error ?? '',
    ...(asked.runId ? { runId: asked.runId } : {}),
    ...(asked.command ? { command: asked.command } : {}),
    ...(asked.attachments?.length ? { attachments: asked.attachments } : {}),
    ...(asked.again ? { again: true } : {}),
  });
  if (!kept) return result;
  sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  return { ...result, filePath: kept };
}

async function closeUnanswered(state: AgentRunState, result: AgentCommandResult): Promise<void> {
  if (result.success || state.status !== 'running') return;
  if (!state.conversationPath || takenBackRuns.has(state.runId)) return;
  state.status = 'failed';
  if (result.error) state.error = result.error;
  state.updatedAt = new Date().toISOString();
  await saveRunState(state).catch((err: unknown) => {
    sendLog(`⚠️ [agent] Could not close run ${state.runId} (${err instanceof Error ? err.message : String(err)})`);
  });
}

async function keepInterruptedRuns(): Promise<void> {
  try {
    const interrupted = (await listInterruptedRuns()).filter((state) => state.conversationPath);
    if (interrupted.length === 0) return;
    const error = t((await loadLanguageData(config.locale)) ?? {}, 'agent.error.interrupted');
    for (const state of interrupted) {
      state.status = 'failed';
      state.error = error;
      state.updatedAt = new Date().toISOString();
      await saveRunState(state);
      await keepFailedTurn({
        conversationPath: state.conversationPath,
        ...(state.conversationId ? { conversationId: state.conversationId } : {}),
        prompt: state.goal,
        error,
        runId: state.runId,
        command: state.mcpCommandName?.trim() || BUILTIN_AGENT_COMMAND,
        ...(state.attachments?.length ? { attachments: state.attachments } : {}),
        again: true,
      });
    }
    sendLog(`[agent] ${interrupted.length} run(s) interrupted by the last exit were kept in their conversations`);
    sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  } catch (err: unknown) {
    sendLog(`⚠️ [agent] Could not settle the runs the last exit interrupted (${err instanceof Error ? err.message : String(err)})`);
  }
}

interface DisclosedServers {
  ids: string[];
  command: string;
}

export function resolveDisclosedServers(serverIds: readonly string[] | undefined): DisclosedServers {
  const wanted = [...new Set((serverIds ?? []).map((id) => id.trim()).filter(Boolean))];
  const resolved = wanted
    .flatMap((id) => {
      const builtin = findBuiltinConnector(id);
      if (builtin) {
        return config[builtin.flag] ? [builtin.descriptor()] : [];
      }
      const server = config.mcpServers.find((entry) => entry.id === id);
      return server && server.agentEnabled !== false ? [server] : [];
    });
  const command = resolved.length === 1
    ? resolveMcpCommandName(resolved[0])
    : BUILTIN_AGENT_COMMAND;
  return { ids: resolved.map((server) => server.id), command };
}

export function registerAgentHandlers(ctx: IpcContext): void {
  void pruneOldRuns(Date.now()).then(keepInterruptedRuns);

  ipcMain.handle(IPC.AGENT_TRUSTED_COMMANDS_LIST, (): readonly TrustedCommand[] => trustedShellCommands());
  ipcMain.handle(IPC.AGENT_TRUSTED_COMMANDS_REMOVE, (_event, raw: unknown): readonly TrustedCommand[] => removeTrustedShellCommand(raw));
  ipcMain.handle(IPC.AGENT_TRUSTED_COMMANDS_CLEAR, (): readonly TrustedCommand[] => clearTrustedShellCommands());

  const deps = { flowManager: ctx.flowManager, getMainWin: ctx.getMainWin };

  ipcMain.handle(
    IPC.AGENT_RUN,
    async (
      _event,
      rawGoal: string,
      targetUrl?: string,
      rawRunId?: string,
      conversationPath?: string,
      attachments?: string[],
      mcpServerIds?: string[],
      web?: boolean,
      knowledgeOnly?: boolean,
      knowledgeFiles?: unknown,
    ): Promise<AgentCommandResult> => {
      const goal = (rawGoal ?? '').trim();
      const strings = (await loadLanguageData(config.locale)) ?? {};
      if (!goal) return { success: false, error: t(strings, 'agent.error.empty') };
      const refused = (error: string): Promise<AgentCommandResult> => settleUnanswered(
        { success: false, error },
        { conversationPath, prompt: goal, command: BUILTIN_AGENT_COMMAND, attachments: attachments?.filter(Boolean) },
      );
      if (!ctx.flowManager) return refused(t(strings, 'agent.error.unavailable'));

      const split = splitKnowledgeIds(mcpServerIds);
      const scoped = resolveDisclosedServers(split.servers);
      if (split.servers.length > 0 && scoped.ids.length === 0) {
        return refused(t(strings, 'mcp.command.unknownServer'));
      }
      const knowledgeIds = configuredKnowledgeIds(split.knowledge);
      const onlyKnowledge = knowledgeOnly === true && knowledgeIds.length > 0;
      const knowledgeScope = onlyKnowledge ? readKnowledgeFileScope(knowledgeFiles, knowledgeIds) : undefined;

      const now = new Date().toISOString();
      const state: AgentRunState = {
        runId: (rawRunId ?? '').trim() || randomUUID(),
        goal,
        providerUrl: (targetUrl ?? '').trim() || config.targetUrl,
        ...(conversationPath ? { conversationPath } : {}),
        ...(attachments?.length ? { attachments: attachments.filter(Boolean) } : {}),
        ...(scoped.ids.length > 0 ? { mcpServerIds: scoped.ids, mcpCommandName: scoped.command } : {}),
        ...(knowledgeIds.length > 0 ? { knowledgeIds } : {}),
        ...(onlyKnowledge ? { knowledgeOnly: true as const } : {}),
        ...(knowledgeScope ? { knowledgeFiles: knowledgeScope } : {}),
        ...(web === false ? { web: false } : {}),
        status: 'running',
        turns: [],
        createdAt: now,
        updatedAt: now,
      };
      let settling: Promise<unknown> | null = null;
      const releaseQuit = keepQuestionAtQuit(() => {
        if (!state.conversationPath || isTempChatMode()) return null;
        if (state.status !== 'running' || takenBackRuns.has(state.runId)) return settling;
        return saveRunState(state);
      });
      try {
        const running = (async (): Promise<AgentCommandResult> => {
          const result = await executeAgentRun(deps, { state, strings, readAnywhere: true });
          await closeUnanswered(state, result);
          return settleUnanswered(result, askedOf(state, goal));
        })();
        settling = running;
        return await running;
      } finally {
        releaseQuit();
      }
    },
  );

  ipcMain.handle(IPC.AGENT_RESUME, async (_event, runId: string, rawAnswer?: string, providerUrl?: unknown): Promise<AgentCommandResult> => {
    const strings = (await loadLanguageData(config.locale)) ?? {};
    const id = (runId ?? '').trim();
    const state = id ? await loadRunState(id) : null;
    if (!state || runHasEnded(state)) return { success: false, error: t(strings, 'agent.error.notResumable') };
    if (isBotRun(state)) {
      sendLog(`[agent] run ${id} not resumed on the desktop: it came from a bot chat`);
      return { success: false, error: t(strings, 'agent.error.notResumable') };
    }
    const answer = (rawAnswer ?? '').trim();
    const asked = askedOf(state, answer || state.goal, !answer);
    const refused = (error: string): Promise<AgentCommandResult> => settleUnanswered({ success: false, error }, asked);
    const persisted = readRunConnectors(state);
    if (persisted.length > 0) {
      const still = resolveDisclosedServers(persisted);
      if (still.ids.length === 0) return refused(t(strings, 'mcp.command.unknownServer'));
      state.mcpServerIds = still.ids;
      state.mcpCommandName = still.command;
    }
    if (state.knowledgeIds?.length) state.knowledgeIds = configuredKnowledgeIds(state.knowledgeIds);
    if (state.knowledgeOnly && !state.knowledgeIds?.length) return refused(t(strings, 'agent.error.notResumable'));
    if (state.knowledgeFiles) {
      const kept = readKnowledgeFileScope(state.knowledgeFiles, state.knowledgeIds ?? []);
      if (!kept) return refused(t(strings, 'agent.error.notResumable'));
      state.knowledgeFiles = kept;
    }
    if (typeof providerUrl === 'string' && providerUrl.trim()) state.providerUrl = normalizeAiUrl(providerUrl);
    const resumeFrom = answer ? applyAnswer(state.turns, answer, { numbered: true }) : dropUnansweredAsk(state.turns);
    state.turns = resumeFrom;
    state.status = 'running';
    state.error = undefined;
    state.errorDetail = undefined;
    state.failure = undefined;
    state.usage = undefined;
    state.updatedAt = new Date().toISOString();
    const result = await executeAgentRun(deps, {
      state,
      resumeFrom,
      strings,
      deliveredPrompt: answer || state.goal,
      readAnywhere: true,
    });
    await closeUnanswered(state, result);
    return settleUnanswered(result, askedOf(state, asked.prompt, asked.again));
  });

  ipcMain.handle(IPC.AGENT_CANCEL, async (_event, runId: string, takeBack?: unknown): Promise<boolean> => {
    const id = (runId ?? '').trim();
    const aborted = abortRun(id);
    if (aborted && takeBack === true) {
      takenBackRuns.add(id);
      takeBackNotes(id);
    }
    if (aborted) cancelAllAgentConfirms('the run was cancelled');
    return aborted;
  });

  ipcMain.handle(IPC.AGENT_NOTE, async (_event, runId: unknown, text: unknown): Promise<boolean> => {
    if (typeof runId !== 'string' || typeof text !== 'string') return false;
    if (!postNote(runId.trim(), text)) return false;
    const closed = redirectAgentConfirms(runId.trim());
    sendLog(`✍️ [Agent] the user wrote to the run while it worked${closed > 0 ? ' — its confirmation set aside' : ''}`);
    return true;
  });

  ipcMain.handle(IPC.AGENT_LIST_RESUMABLE, async (): Promise<AgentRunSummary[]> => {
    try {
      return await listResumableRuns();
    } catch {
      return [];
    }
  });

  ipcMain.handle(IPC.AGENT_GET_RUN, async (_event, runId: string): Promise<AgentRunState | null> => {
    try {
      return await loadRunState((runId ?? '').trim());
    } catch {
      return null;
    }
  });

  ipcMain.handle(IPC.AGENT_DISCARD, async (_event, runId: string): Promise<boolean> => {
    try {
      await deleteRunState((runId ?? '').trim());
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(
    IPC.AGENT_SET_CONNECTORS,
    async (_event, filePath: string, serverIds: string[], web?: boolean, agent?: boolean, knowledgeOnly?: boolean, knowledgeFiles?: unknown): Promise<boolean> => {
      const target = (filePath ?? '').trim();
      if (!target) return false;
      try {
        const split = splitKnowledgeIds(serverIds);
        const { ids } = resolveDisclosedServers(split.servers);
        const kb = configuredKnowledgeIds(split.knowledge);
        await mergeConversationThread(target, {
          ...(ids.length > 0 ? { mcp: ids } : { mcp: undefined }),
          kb: kb.length > 0 ? kb : undefined,
          kbOnly: knowledgeOnly === true && kb.length > 0 ? true : undefined,
          kbFiles: knowledgeOnly === true ? readKnowledgeFileScope(knowledgeFiles, kb) : undefined,
          web: web === true ? true : web === false ? false : undefined,
          agent: agent === true ? true : undefined,
        });
        return true;
      } catch (err: unknown) {
        sendLog(`⚠️ Could not remember this conversation's connectors (${err instanceof Error ? err.message : String(err)})`);
        return false;
      }
    },
  );
}
