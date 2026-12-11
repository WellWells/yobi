import { IPC } from '../../shared/types';
import { IMAGE_CHAT_FLOW_ID, imageProviderUrl, parseImageRequest } from '../../shared/imageRequest';
import type { ImageProvider } from '../../shared/imageRequest';
import { pickConversationTitle } from '../../shared/conversationTitle';
import { compactPreview } from '../../shared/textBudget';
import { estimateUsage } from '../../shared/tokenEstimate';
import { config } from '../config';
import { listOutputFiles } from '../files';
import { sendLog, sendToRenderer } from '../helpers';
import { localizeUserFacingError, t } from '../i18n';
import { nextFallbackProviders } from '../providerFallback';
import { detectProvider, getProviderLabel, preparePromptForProvider, runAutomation } from '../providers';
import { chatgptConversationId, discardChatgptConversation } from '../providers/chatgptDiscard';
import { withAnswerSvgPictures } from '../providers/generatedImages';
import { getTempChatConversation, isTempChatMode } from '../tempChat';
import type { ConversationTurn } from '../../shared/conversationDoc';
import { loadConversation } from './conversationStore';
import { IMAGE_CONTEXT_TURNS, buildImagePrompt, pointsBack } from './imagePrompt';
import { ensureWorkerWindow } from '../windows';
import { yieldRunSlot } from '../flow/flowQueue';
import { stopSignal, withStopSignal } from '../flow/stopSignal';
import { workerTurn } from '../flow/workerTurn';
import { busyUntilSettled } from '../conversationBusy';
import { answerTextWithPictures, keepAnswerPictures } from './answerPictures';
import { deliverCommandResultToTempChat, saveCommandOutput } from './commandOutput';
import type { CommandOrigin } from './commandOrigin';
import type { FlowManager } from '../flow';

type Strings = Record<string, string>;

export interface ImageRunRequest {
  prompt: string;
  provider?: ImageProvider;
  strings: Strings;
  origin: CommandOrigin;
  conversationPath?: string;
  fileLabel?: string;
  clientToken?: string;
  signal?: AbortSignal;
  sendId?: string;
  claimWrite?: () => boolean;
}

export interface ImageRunOutcome {
  success: boolean;
  error?: string;
  filePath?: string;
  answer?: string;
  title?: string;
  files?: string[];
  providerLabel: string;
}

export type ImageMiss = 'limit' | 'declined';

const LIMIT_WORDS = /(?:上限|限額|限额|額度|额度|配額|配额|用完|用盡|用尽|明天再|稍後再試|稍后再试|升級|升级|(?<![a-z])(?:limit|quota|tomorrow|try again later|come back later|upgrade)(?![a-z]))/i;

export function classifyImageMiss(reply: string): ImageMiss {
  return LIMIT_WORDS.test(reply) ? 'limit' : 'declined';
}

export function imageMissMessage(miss: ImageMiss, providerLabel: string, reply: string, strings: Strings): string {
  const said = compactPreview(reply.replace(/\s+/g, ' ').trim(), 240);
  const key = miss === 'limit' ? 'image.error.limit' : said ? 'image.error.declined' : 'image.error.empty';
  return t(strings, key, { provider: providerLabel, reply: said });
}

interface Drawn {
  response: string;
  title: string;
  files: string[];
}

async function drawOnWeb(prompt: string, providerUrl: string): Promise<Drawn> {
  return yieldRunSlot(() => workerTurn(providerUrl, stopSignal(), () => ensureWorkerWindow(config.targetUrl, 'automation'), async (worker) => {
    const prepared = preparePromptForProvider(prompt, providerUrl, { refuseCut: true });
    const chatgpt = detectProvider(providerUrl) === 'chatgpt';
    const parkedOn = chatgptConversationId(worker.webContents.getURL());
    const result = await runAutomation(
      worker,
      prepared.prompt,
      config.responseTimeout,
      providerUrl,
      undefined,
      undefined,
      false,
      chatgpt ? false : undefined,
    );
    const pictured = await withAnswerSvgPictures(worker, result);
    const images = pictured.images ?? [];
    const files = await keepAnswerPictures(images, getProviderLabel(providerUrl));
    const created = chatgptConversationId(result.threadUrl);
    if (chatgpt && created && created !== parkedOn && files.length >= images.length) {
      await discardChatgptConversation(worker.webContents, result.threadUrl);
    }
    return { response: pictured.response, title: pictured.title, files };
  }));
}

export interface AgentDrawing {
  files: string[];
  providerLabel: string;
  reply: string;
  miss?: ImageMiss;
  instead?: string;
}

async function drawOnceForAgent(prompt: string, provider: ImageProvider | null): Promise<AgentDrawing> {
  const providerUrl = imageProviderUrl(provider);
  const providerLabel = getProviderLabel(providerUrl);
  sendLog(`🖼️ [Agent] Drawing on ${providerLabel}: "${compactPreview(prompt, 80)}"`);
  const drawn = await drawOnWeb(prompt, providerUrl);
  const { files } = drawn;
  if (files.length === 0) {
    const miss = classifyImageMiss(drawn.response);
    sendLog(`⚠️ [Agent] ${providerLabel} drew nothing (${miss}): ${compactPreview(drawn.response, 160)}`);
    return { files, providerLabel, reply: drawn.response, miss };
  }
  sendLog(`✅ [Agent] ${files.length} picture(s) from ${providerLabel}`);
  return { files, providerLabel, reply: drawn.response };
}

async function chatgptCanStandIn(): Promise<boolean> {
  if (!config.providerFallback) return false;
  const [next] = await nextFallbackProviders(['gemini'], {
    hidden: config.hiddenProviders,
    attachmentCount: 0,
    imageRequest: true,
    temporary: false,
  });
  return next === 'chatgpt';
}

export async function drawPicturesForAgent(prompt: string, provider: ImageProvider | null): Promise<AgentDrawing> {
  const first = await drawOnceForAgent(prompt, provider);
  if (provider !== null || first.miss !== 'limit' || !(await chatgptCanStandIn())) return first;
  sendLog(`🔁 [Agent] ${first.providerLabel} has used up its pictures — drawing on ChatGPT instead`);
  try {
    return { ...await drawOnceForAgent(prompt, 'chatgpt'), instead: first.providerLabel };
  } catch (err: unknown) {
    sendLog(`⚠️ [Agent] ChatGPT could not take the drawing: ${err instanceof Error ? err.message : String(err)}`);
    return first;
  }
}

async function earlierTurns(conversationPath: string | undefined, tempChat: boolean): Promise<ConversationTurn[]> {
  if (tempChat) return (await getTempChatConversation())?.turns ?? [];
  if (!conversationPath) return [];
  return (await loadConversation(conversationPath))?.doc.turns ?? [];
}

export function runImageCommand(flowManager: FlowManager | undefined, request: ImageRunRequest): Promise<ImageRunOutcome> {
  const { prompt, strings, conversationPath, origin } = request;
  const asked = parseImageRequest(prompt);
  const providerUrl = imageProviderUrl(asked?.provider ?? request.provider ?? null);
  const pagePrompt = asked?.prompt || prompt;
  const providerLabel = getProviderLabel(providerUrl);
  const tempChat = origin === 'app' && isTempChatMode();
  let startedAt = Date.now();

  const deliver = async (drawn: Drawn, files: string[]): Promise<ImageRunOutcome> => {
    const response = answerTextWithPictures(drawn.response, files.length, strings);
    const title = pickConversationTitle({ provider: drawn.title, prompt });
    const usage = estimateUsage(prompt, drawn.response);
    const markdownOptions = {
      prompt,
      turnMeta: { c: IMAGE_CHAT_FLOW_ID },
      response,
      title,
      provider: providerLabel,
      providerLabel: strings['md.provider'] ?? 'Provider',
      promptLabel: strings['md.prompt'] ?? 'Prompt',
      responseLabel: strings['md.response'] ?? 'Response',
      timestampLabel: strings['md.timestamp'] ?? 'Time',
    };
    const result = {
      markdownOptions,
      prompt,
      response,
      providerLabel,
      command: IMAGE_CHAT_FLOW_ID,
      usage,
      startedAt,
      chatMedia: files,
    };
    if (tempChat) {
      deliverCommandResultToTempChat(result);
      return { success: true, answer: response, title, files, providerLabel };
    }
    if (request.claimWrite && !request.claimWrite()) {
      sendLog('⏹️ [Image] Yobi is closing and kept the question already — the picture is not added');
      return { success: false, error: '', providerLabel };
    }
    const filePath = await saveCommandOutput({
      ...result,
      conversationPath,
      ...(request.fileLabel ? { fileLabel: request.fileLabel } : {}),
    });
    sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
    return { success: true, filePath, answer: response, title, files, providerLabel };
  };

  const stopped = (): ImageRunOutcome => {
    sendLog('⏹️ [Image] Stopped from the composer — nothing is added to the conversation');
    return { success: false, error: localizeUserFacingError('Aborted by user', strings), providerLabel };
  };

  const run = async (): Promise<ImageRunOutcome> => {
    if (request.signal?.aborted) return stopped();
    startedAt = Date.now();
    sendLog(`🖼️ [Image] Drawing on ${providerLabel}${detectProvider(providerUrl) === 'chatgpt' ? ' (conversation deleted afterwards)' : ''}: "${compactPreview(prompt, 80)}"`);
    try {
      const earlier = await earlierTurns(conversationPath, tempChat);
      if (earlier.length > 0 && pointsBack(pagePrompt)) sendLog(`🧵 [Image] Sending the last ${Math.min(earlier.length, IMAGE_CONTEXT_TURNS)} turn(s) along as context`);
      const drawn = await withStopSignal(request.signal, () => drawOnWeb(buildImagePrompt(pagePrompt, earlier), providerUrl));
      if (request.signal?.aborted) return stopped();
      const { files } = drawn;
      if (files.length === 0) {
        const miss = classifyImageMiss(drawn.response);
        sendLog(`⚠️ [Image] ${providerLabel} drew nothing (${miss}): ${compactPreview(drawn.response, 160)}`);
        return { success: false, error: imageMissMessage(miss, providerLabel, drawn.response, strings), providerLabel };
      }
      sendLog(`✅ [Image] ${files.length} picture(s) from ${providerLabel} in ${((Date.now() - startedAt) / 1_000).toFixed(1)}s`);
      return await deliver(drawn, files);
    } catch (err: unknown) {
      if (request.signal?.aborted) return stopped();
      const raw = err instanceof Error ? err.message : String(err);
      sendLog(`❌ [Image] ${raw}`);
      return { success: false, error: localizeUserFacingError(raw, strings), providerLabel };
    }
  };

  const queued = flowManager
    ? flowManager.enqueueExternalTask(
      t(strings, 'image.queueLabel', { prompt: compactPreview(prompt, 40) }),
      run,
      (err) => ({
        success: false,
        error: localizeUserFacingError(err instanceof Error ? err.message : String(err), strings),
        providerLabel,
      }),
      undefined,
      (request.clientToken ?? '').trim() || undefined,
      conversationPath,
    )
    : run();
  return busyUntilSettled(conversationPath, 'flowCommand', queued, request.sendId);
}
