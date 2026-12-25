import { useCallback } from 'react';
import type { AgentCommandResult, AgentRunSummary } from '../../../shared/types';
import { useAppStore } from '../store/appStore';
import { agentApi } from '../api/electronApi';
import { answeringRun, choiceAnswer, pendingQuestionFrom, useAgentRunStore } from '../store/useAgentRunStore';
import type { AgentChoicePick } from '../store/useAgentRunStore';
import type { KnowledgeFileScope } from '../../../shared/knowledgeBase';
import { conversationForSend } from './conversationForSend';
import { showConversation } from './openConversationFile';
import { useCommandTurn } from './useCommandTurn';
import { conversationOf, sameTempChat, sendOrigin, type SendOrigin } from '../utils/sendOrigin';

async function openRunConversation(conversationPath: string | undefined): Promise<string> {
  const { files, selectedFile } = useAppStore.getState();
  const open = selectedFile?.path ?? '';
  const file = conversationPath === open ? undefined : files.find((candidate) => candidate.path === conversationPath);
  if (!file) return open;
  await showConversation(file);
  return file.path;
}

export function useAgentRunner(
  onError?: (message: string) => void,
  onUsedWeb?: (conversationPath: string) => void,
) {
  const setResumable = useAgentRunStore((s) => s.setResumable);
  const { begin, finish, fail, refuse, originOf } = useCommandTurn();

  const refreshResumable = useCallback(async (): Promise<void> => {
    setResumable(await agentApi.listResumable());
  }, [setResumable]);

  const trackQuestion = useCallback((
    res: AgentCommandResult,
    runId: string,
    mcpServerIds?: readonly string[],
  ): void => {
    useAgentRunStore.getState().setPendingQuestion(pendingQuestionFrom(res, runId, mcpServerIds));
  }, []);

  const track = useCallback(async (
    conversationPath: string,
    goal: string,
    runId: string,
    attachments: string[],
    call: () => Promise<AgentCommandResult>,
    mcpServerIds?: readonly string[],
    from: SendOrigin = sendOrigin(),
  ): Promise<void> => {
    const sendId = begin({ conversationPath, prompt: goal, runId, attachments });
    try {
      const res = await call();
      const origin = originOf(sendId);
      if (res.usedWeb) onUsedWeb?.(origin);
      if (res.unreadNotes?.length) useAppStore.getState().giveBack(origin, { text: res.unreadNotes.join('\n\n'), files: [] });
      if (conversationPath || sameTempChat(from)) trackQuestion(res, runId, mcpServerIds);
      if (res.success) await finish(sendId, res.filePath);
      else if (!fail(sendId, res.filePath) && res.error) onError?.(res.error);
    } catch (err: unknown) {
      if (!refuse(sendId)) onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      await refreshResumable();
    }
  }, [begin, finish, fail, refuse, originOf, onError, onUsedWeb, refreshResumable, trackQuestion]);

  const run = useCallback(async (
    goal: string,
    targetUrl: string,
    attachments: string[] = [],
    mcpServerIds: readonly string[] = [],
    web?: boolean,
    knowledgeOnly = false,
    knowledgeFiles?: KnowledgeFileScope,
    handedOver?: string,
    from: SendOrigin = sendOrigin(),
  ): Promise<void> => {
    const answering = handedOver === undefined
      ? answeringRun(useAgentRunStore.getState().pendingQuestion, conversationOf(from), mcpServerIds)
      : null;
    const conversationPath = answering ? conversationOf(from) : handedOver ?? await conversationForSend(goal, from);
    const runId = answering?.runId ?? crypto.randomUUID();
    const scope = mcpServerIds.length > 0 ? [...mcpServerIds] : undefined;
    return track(conversationPath, goal, runId, attachments, () => (answering
      ? agentApi.resume(runId, goal, targetUrl, attachments)
      : agentApi.run(goal, targetUrl, runId, conversationPath || undefined, attachments, scope, web, knowledgeOnly || undefined, knowledgeOnly ? knowledgeFiles : undefined)), mcpServerIds, from);
  }, [track]);

  const resume = useCallback(async (entry: AgentRunSummary, providerUrl?: string, shown?: string, files: string[] = []): Promise<void> => {
    const target = providerUrl ?? entry.providerUrl;
    const conversationPath = await openRunConversation(entry.conversationPath);
    return track(conversationPath, shown ?? entry.goal, entry.runId, files, () => agentApi.resume(entry.runId, undefined, target));
  }, [track]);

  const answer = useCallback(async (pick: AgentChoicePick): Promise<void> => {
    const pending = choiceAnswer(useAgentRunStore.getState().pendingQuestion, pick);
    if (!pending) return;
    useAgentRunStore.getState().setPendingQuestion(null);
    const target = useAppStore.getState().aiUrl;
    const open = useAppStore.getState().selectedFile?.path ?? '';
    return track(open, pick.text, pick.runId, [], () => agentApi.resume(pick.runId, pick.text, target), pending.mcpServerIds);
  }, [track]);

  const discard = useCallback(async (runId: string): Promise<void> => {
    const pending = useAgentRunStore.getState().pendingQuestion;
    if (pending?.runId === runId) useAgentRunStore.getState().setPendingQuestion(null);
    await agentApi.discard(runId);
    await refreshResumable();
  }, [refreshResumable]);

  return { run, resume, answer, discard };
}
