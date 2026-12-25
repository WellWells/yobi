import { sendChatTurn } from './chat/chatRuns';
import { config } from './config';
import { listOutputFiles } from './files';
import { discardEmptyConversation } from './output';
import { sendToRenderer, sendWebNotification } from './helpers';
import { getLangCache, localizeUserFacingError, t } from './i18n';
import { TaskHardTimeoutError, TaskSkippedError } from './queueManager';
import { deleteTempAttachments } from './telegram/fileDownload';
import { answersBeingWritten, isBeingAnswered, keepFailedQuestion, noteKeptFailure } from './chat/failedTurns';
import type { KeptQuestion } from './chat/failedTurns';
import { keepUnansweredShellTurn } from './chat/shellTurns';
import { resolveTaskChatContext } from './chat/taskChatContext';
import { taskPromptForOutput } from './chat/taskPrompt';
import { isTempChatMode } from './tempChat';
import { wasStopped } from './chat/taskStop';
import { IPC } from '../shared/types';
import type { Task } from '../shared/types';
import type { TelegramRuntime } from './telegram';
import type { LineRuntime } from './line';

export interface TaskReportDeps {
  telegramRuntime: TelegramRuntime;
  lineRuntime: LineRuntime;
}

const remotelyReported = new WeakSet<Task>();
const locallyNotified = new WeakSet<Task>();
const chatTurnReported = new WeakSet<Task>();

export function claimChatTurnReport(task: Task): boolean {
  if (!task.sendId) return false;
  if (chatTurnReported.has(task)) return false;
  chatTurnReported.add(task);
  return true;
}

export function claimRemoteReply(task: Task): boolean {
  if (!task.replyTarget && !task.lineReplyTarget) return false;
  if (remotelyReported.has(task)) return false;
  remotelyReported.add(task);
  return true;
}

export function claimLocalNotification(task: Task): boolean {
  if (locallyNotified.has(task)) return false;
  locallyNotified.add(task);
  return true;
}

function askedInTempChat(task: Task): boolean {
  return resolveTaskChatContext(task, task.temporaryChat ?? isTempChatMode()).temporary;
}

async function reportUnansweredShellTurn(task: Task, message: string, stopped: boolean): Promise<void> {
  const kept = task.shell
    ? await keepUnansweredShellTurn({
      prompt: task.displayPrompt ?? '',
      sent: task.prompt,
      shell: task.shell,
      conversationPath: task.conversationPath,
      temporary: askedInTempChat(task),
    })
    : null;
  sendChatTurn({
    sendId: task.sendId ?? '',
    conversationPath: kept ?? task.conversationPath ?? '',
    phase: 'error',
    error: stopped ? '' : message,
    ...(kept !== null ? { kept: true as const } : {}),
    ...(stopped ? { stopped: true as const } : {}),
  });
  if (kept) sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  else if (kept === null && task.conversationPath && await discardEmptyConversation(task.conversationPath, task.sendId)) {
    sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  }
}

export function reportChatTurnFailure(task: Task, message: string): void {
  void reportChatTurn(task, message);
}

function reportChatTurn(task: Task, message: string): Promise<unknown> {
  if (!claimChatTurnReport(task)) return Promise.resolve();
  const stopped = wasStopped(task);
  if (task.shell) return reportUnansweredShellTurn(task, message, stopped);
  const send: UnansweredSend = {
    sendId: task.sendId ?? '',
    conversationPath: task.conversationPath ?? '',
    prompt: taskPromptForOutput(task),
    ...(task.attachments?.length && !task.ephemeralAttachments ? { attachments: task.attachments } : {}),
    temporary: askedInTempChat(task),
  };
  const kept = reportUnanswered(send, stopped ? '' : message, stopped);
  noteKeptFailure(task, kept);
  return kept;
}

export function keepQueuedQuestions(tasks: readonly Task[], reason: string): Promise<unknown> | null {
  const waiting = tasks.filter((task) => task.sendId && task.conversationPath && !isBeingAnswered(task));
  if (waiting.length === 0) return answersBeingWritten();
  return Promise.allSettled(waiting.map((task) => reportChatTurn(task, reason))).then(() => answersBeingWritten());
}

export interface UnansweredSend {
  sendId: string;
  conversationPath: string;
  prompt?: string;
  attachments?: readonly string[];
  temporary?: boolean;
}

export async function reportSendFailure(send: UnansweredSend, message: string, stopped = false): Promise<string | null> {
  return (await reportUnanswered(send, message, stopped))?.file ?? null;
}

async function reportUnanswered(send: UnansweredSend, message: string, stopped: boolean): Promise<KeptQuestion | null> {
  const { sendId, conversationPath } = send;
  const kept = stopped || send.temporary || !conversationPath || !send.prompt?.trim()
    ? null
    : await keepFailedQuestion({
      conversationPath,
      prompt: send.prompt,
      error: message,
      ...(send.attachments?.length ? { attachments: send.attachments } : {}),
    });
  sendChatTurn({
    sendId,
    conversationPath: kept?.file ?? conversationPath,
    phase: 'error',
    error: message,
    ...(kept ? { kept: true as const } : {}),
    ...(stopped ? { stopped: true as const } : {}),
  });

  if (kept) {
    sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
    return kept;
  }
  if (conversationPath && await discardEmptyConversation(conversationPath, sendId || undefined)) {
    sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
  }
  return null;
}

export function handleDiscardedTask(task: Task): void {
  reportChatTurnFailure(task, t(getLangCache(), 'main.error.taskCancelled'));
  if (task.ephemeralAttachments && task.attachments?.length) {
    void deleteTempAttachments(task.attachments);
  }
}

export async function replyRemoteError(
  task: Task,
  deps: TaskReportDeps,
  reported: { providerLabel: string; message: string },
): Promise<void> {
  if (!claimRemoteReply(task)) return;
  const payload = task.uploadFallback
    ? { ...reported, message: t(getLangCache(), 'telegram.media.fallbackFailed') }
    : reported;
  if (task.replyTarget) await deps.telegramRuntime.sendTaskError(task.replyTarget, payload);
  if (task.lineReplyTarget) await deps.lineRuntime.sendTaskError(task.lineReplyTarget.chatId, payload);
}

function queueFailureMessage(err: unknown, strings: Record<string, string>): string {
  if (err instanceof TaskHardTimeoutError) {
    return t(strings, 'main.error.taskTimeout', { minutes: String(err.timeoutMinutes) });
  }
  if (err instanceof TaskSkippedError) return t(strings, 'main.error.taskSkipped');
  return localizeUserFacingError(err instanceof Error ? err.message : String(err), strings);
}

export async function notifyQueueLevelFailure(
  task: Task,
  err: unknown,
  deps: TaskReportDeps,
  providerLabelFor: (targetUrl: string) => string,
  onLog: (message: string) => void,
): Promise<void> {
  if (wasStopped(task)) {
    onLog(`[${task.id}] 🛑 Stopped by the user`);
    reportChatTurnFailure(task, '');
    return;
  }
  const strings = getLangCache();
  const message = queueFailureMessage(err, strings);

  onLog(`[${task.id}] ❌ ${message}`);
  reportChatTurnFailure(task, message);

  if (!task.replyTarget && !task.lineReplyTarget) {
    if (config.notifyEvents.chatFailure && claimLocalNotification(task)) {
      sendWebNotification(t(strings, 'notify.chat.failure.title'), message, 'error');
    }
    return;
  }

  const providerLabel = providerLabelFor(task.targetUrl ?? config.targetUrl);
  try {
    await replyRemoteError(task, deps, { providerLabel, message });
  } catch (notifyErr: unknown) {
    onLog(`[${task.id}] ⚠️ failed to report the queue-level failure: ${(notifyErr as Error).message}`);
  }
}
