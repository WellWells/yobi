import { runAutomation, getProviderLabel, preparePromptForProvider } from '../providers';
import type { AutomationResult } from '../providers';
import { withAnswerSvgPictures } from '../providers/generatedImages';
import { runByokCompletion } from '../providers/byokClient';
import type { ByokImage } from '../providers/byokClient';
import { byokImagesFor, withByokImages } from '../providers/byokImages';
import { geminiCapFellSince } from '../providers/geminiPromptTooLong';
import { promptCapFor } from './conversationContext';
import { executeConversationalSend, planConversationSend, planTurn } from './conversationTurnRunner';
import type { ConversationSendPlan, ConversationalSendResult, PlaceContextBuilder } from './conversationTurnRunner';
import type { TaskChatContext } from './taskChatContext';
import { taskMemoryInstruction, taskNativeReminder } from './taskMemory';
import type { ResolvedMemory } from '../memory';
import { RECAP_RULE, recapRules } from './recapPrompt';
import { buildPlaceContext } from '../mapUrlPrompt';
import { getTempChatConversation } from '../tempChat';
import { config } from '../config';
import { isByokTargetUrl } from '../../shared/types';
import type { PromptPreferences, Task } from '../../shared/types';
import { sendLog, sanitizeRequesterName } from '../helpers';
import { llmLane } from '../flow/lanes';
import { buildCombinedPromptFromPrefs, buildTaskInstruction, getLangCache, t } from '../i18n';
import { ensureWorkerWindow } from '../windows';
import { workerWindowUnavailable } from '../workerWindowError';
import { clickStopGeneration } from '../providers/stopGeneration';
import { stopPageOnAbort, taskStopSignal, throwIfStopped } from './taskStop';

function resolvePromptPrefs(task: Task, own: boolean): PromptPreferences {
  const isBotTask = task.source === 'telegram' || task.source === 'line';
  if (!isBotTask) return config.promptPreferences;
  return {
    ...config.promptPreferences,
    nickname: sanitizeRequesterName(task.requesterName),
    ...(own ? {} : { customInstructions: '' }),
  };
}

export function providerNamesItsThread(targetUrl: string): boolean {
  return !isByokTargetUrl(targetUrl);
}

export interface TaskSendContext {
  task: Task;
  chatContext: TaskChatContext;
  memory: ResolvedMemory;
  recapWanted: boolean;
}

export interface TaskSendResult {
  plan: ConversationSendPlan | null;
  sent: ConversationalSendResult;
  sentAt: string;
  byokImages: ByokImage[] | undefined;
}

export async function sendTaskTo(ctx: TaskSendContext, sendUrl: string): Promise<TaskSendResult> {
  const { task, chatContext, memory, recapWanted } = ctx;
  const { id, prompt } = task;
  const sendLabel = getProviderLabel(sendUrl);
  const placeContext: PlaceContextBuilder = (place, limit, measure) => buildPlaceContext(place, limit, measure, taskStopSignal(task));
  const planTurnFor = async (allowNative: boolean): Promise<ConversationSendPlan | null> => {
    const shared = {
      targetUrl: sendUrl,
      userPrompt: prompt,
      timeoutMs: config.responseTimeout,
      allowNative,
      ...(task.external || task.mapPlace ? {} : { placeContext }),
    };
    if (chatContext.conversationPath) {
      return planConversationSend({ conversationPath: chatContext.conversationPath, ...shared });
    }
    if (!chatContext.useTemporaryContext) return null;
    const tempDoc = await getTempChatConversation();
    return tempDoc ? planTurn({ doc: tempDoc, ...shared }) : null;
  };
  const capAtPlan = promptCapFor(sendUrl);
  let plan = await planTurnFor(true);
  if (plan) {
    const { dropped, summarized } = plan.turnMeta;
    const detail = plan.mode === 'native'
      ? (plan.editedReplies
        ? `resuming the provider thread with ${plan.editedReplies} edited reply(ies) ahead of the question`
        : 'resuming the provider thread, nothing resent')
      : [
        `${plan.previousTurnCount} prior turn(s)`,
        summarized ? `${summarized} summarized` : '',
        dropped ? `${dropped} dropped` : '',
      ].filter(Boolean).join(', ');
    sendLog(`[${id}] 🧵 Context: ${plan.mode} — ${detail}`);
  }

  const isOpeningTurn = (plan?.previousTurnCount ?? 0) === 0;
  const needsTitle = isOpeningTurn && !task.title?.trim();
  const wantsTitleMarker = needsTitle && !providerNamesItsThread(sendUrl);
  if (wantsTitleMarker) {
    sendLog(`[${id}] 🏷️ ${sendLabel} has no thread title — asking the model to name this conversation`);
  }

  const dynamicInstruction = [
    buildCombinedPromptFromPrefs(resolvePromptPrefs(task, memory.own), getLangCache()),
    taskMemoryInstruction(memory),
  ].filter(Boolean).join('\n');
  const instruction = buildTaskInstruction(
    dynamicInstruction,
    config.syncSystemLanguageToModel,
    config.locale,
    [
      ...(wantsTitleMarker ? [t(getLangCache(), 'chat.title.markerRule')] : []),
      ...(recapWanted ? recapRules(plan?.recap) : []),
    ],
  );
  const withInstruction = (text: string): string => (instruction ? `${instruction}\n\n${text}` : text);
  const ownText = !task.external && !task.displayPrompt && !task.mapPlace;

  const runBrowserTask = async (
    outgoingPrompt: string,
    expectThreadUrl?: string,
  ): Promise<AutomationResult & { sentPrompt: string }> => llmLane.runExclusive(async () => {
    throwIfStopped(task);
    const preparedPrompt = preparePromptForProvider(outgoingPrompt, sendUrl, { refuseCut: ownText });
    if (preparedPrompt.removedBlankLines) {
      sendLog(`[${id}] ✂️ Removed blank lines before sending to ${sendLabel}`);
    }
    if (preparedPrompt.truncated) {
      sendLog(`[${id}] ✂️ Prompt truncated to ${preparedPrompt.capLabel} for ${sendLabel}`);
    }
    const activeWorker = await ensureWorkerWindow(config.targetUrl, 'automation');
    if (!activeWorker || activeWorker.isDestroyed()) throw workerWindowUnavailable();
    throwIfStopped(task);
    const releaseStop = stopPageOnAbort(
      taskStopSignal(task),
      async () => !activeWorker.isDestroyed() && clickStopGeneration(activeWorker.webContents, sendUrl),
      (clicked) => sendLog(`[${id}] 🛑 ${clicked ? `Stopped ${sendLabel}'s answer` : `${sendLabel} showed no stop control`}`),
    );
    let automated: AutomationResult;
    try {
      automated = await runAutomation(
        activeWorker,
        preparedPrompt.prompt,
        config.responseTimeout,
        sendUrl,
        task.attachments,
        expectThreadUrl,
        needsTitle,
        chatContext.temporary,
      );
    } catch (err) {
      throwIfStopped(task);
      throw err;
    } finally {
      releaseStop();
    }
    throwIfStopped(task);
    const pictured = await withAnswerSvgPictures(activeWorker, automated);
    return { ...pictured, sentPrompt: preparedPrompt.prompt };
  });

  const byokImages = isByokTargetUrl(sendUrl)
    ? await byokImagesFor(sendUrl, task.attachments, `[${id}]`)
    : undefined;

  const sentAt = new Date().toISOString();
  const withNativeReminder = taskNativeReminder(memory, plan?.thread.threadAt, recapWanted ? [RECAP_RULE] : []);
  const send = (planned: ConversationSendPlan | null): Promise<ConversationalSendResult> => executeConversationalSend({
    plan: planned,
    targetUrl: sendUrl,
    userPrompt: prompt,
    replanAsReplay: () => planTurnFor(false),
    withInstruction,
    ...(withNativeReminder ? { withNativeReminder } : {}),
    runBrowser: runBrowserTask,
    runByok: (outgoing) => runByokCompletion(
      sendUrl,
      withByokImages(outgoing, byokImages),
      config.responseTimeout,
      taskStopSignal(task),
    ),
    onThreadLost: () => sendLog(`[${id}] 🧵 Stored conversation thread is gone — continuing with a text recap`),
  });
  let sent: ConversationalSendResult;
  try {
    sent = await send(plan);
  } catch (err) {
    if (!geminiCapFellSince(capAtPlan, err)) throw err;
    sendLog(`[${id}] ✂️ ${sendLabel} takes only ${promptCapFor(sendUrl)} characters now — planning the turn again`);
    plan = plan ? await planTurnFor(true) : null;
    sent = await send(plan);
  }
  return { plan, sent, sentAt, byokImages };
}
