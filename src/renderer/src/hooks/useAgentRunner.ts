import { startTransition, useCallback } from 'react';
import type { AgentCommandResult, AgentRunSummary } from '../../../shared/types';
import { useAppStore } from '../store/appStore';
import { agentApi, fileApi } from '../api/electronApi';
import { answeringRun, choiceAnswer, pendingQuestionFrom, useAgentRunStore } from '../store/useAgentRunStore';
import type { AgentChoicePick } from '../store/useAgentRunStore';
import type { KnowledgeFileScope } from '../../../shared/knowledgeBase';
import { conversationForSend } from './conversationForSend';
import { useCommandTurn } from './useCommandTurn';
import { giveBackStoppedPrompt } from '../utils/stoppedSends';

async function openRunConversation(conversationPath: string | undefined): Promise<void> {
  if (!conversationPath) return;
  const store = useAppStore.getState();
  if (store.selectedFile?.path === conversationPath) return;
  const file = store.files.find((candidate) => candidate.path === conversationPath);
  if (!file) return;
  store.selectFile(file);
  const content = await fileApi.getContent(file.path);
  if (useAppStore.getState().selectedFile?.path !== file.path) return;
  startTransition(() => useAppStore.getState().setFileContent(content));
}

export function useAgentRunner(
  onError?: (message: string) => void,
  onUsedWeb?: () => void,
) {
  const setResumable = useAgentRunStore((s) => s.setResumable);
  const { begin, finish, fail } = useCommandTurn();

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
  ): Promise<void> => {
    const sendId = begin({ conversationPath, prompt: goal, runId, attachments });
    try {
      const res = await call();
      if (res.usedWeb) onUsedWeb?.();
      if (res.unreadNotes?.length) giveBackStoppedPrompt(res.unreadNotes.join('\n\n'));
      trackQuestion(res, runId, mcpServerIds);
      if (res.success) await finish(sendId, res.filePath);
      else if (!fail(sendId, res.filePath) && res.error) onError?.(res.error);
    } catch (err: unknown) {
      if (!fail(sendId)) onError?.(err instanceof Error ? err.message : String(err));
    } finally {
      await refreshResumable();
    }
  }, [begin, finish, fail, onError, onUsedWeb, refreshResumable, trackQuestion]);

  const run = useCallback(async (
    goal: string,
    targetUrl: string,
    attachments: string[] = [],
    mcpServerIds: readonly string[] = [],
    web?: boolean,
    knowledgeOnly = false,
    knowledgeFiles?: KnowledgeFileScope,
    handedOver?: string,
  ): Promise<void> => {
    const open = useAppStore.getState().selectedFile?.path ?? '';
    const answering = handedOver === undefined
      ? answeringRun(useAgentRunStore.getState().pendingQuestion, open, mcpServerIds)
      : null;
    const conversationPath = answering ? open : handedOver ?? await conversationForSend(goal);
    const runId = answering?.runId ?? crypto.randomUUID();
    const sending = answering ? [] : attachments;
    const scope = mcpServerIds.length > 0 ? [...mcpServerIds] : undefined;
    return track(conversationPath, goal, runId, sending, () => (answering
      ? agentApi.resume(runId, goal, targetUrl)
      : agentApi.run(goal, targetUrl, runId, conversationPath || undefined, sending, scope, web, knowledgeOnly || undefined, knowledgeOnly ? knowledgeFiles : undefined)), mcpServerIds);
  }, [track]);

  const resume = useCallback(async (entry: AgentRunSummary, providerUrl?: string, shown?: string): Promise<void> => {
    const target = providerUrl ?? entry.providerUrl;
    await openRunConversation(entry.conversationPath);
    const open = useAppStore.getState().selectedFile?.path ?? '';
    return track(open, shown ?? entry.goal, entry.runId, [], () => agentApi.resume(entry.runId, undefined, target));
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
