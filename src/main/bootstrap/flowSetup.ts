import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { DEFAULT_CAPTURE_WIDTH, IPC } from '../../shared/types';
import { SYSTEM_FOLDERS } from '../../shared/conversationFolders';
import { config } from '../config';
import { sendToRenderer } from '../helpers';
import { getWorkerWin, ensureWorkerWindow } from '../windows';
import { captureMarkdownDocument } from '../capture';
import { zipSingleFile } from '../captureClipboard';
import { captureScreenToFile } from '../screenCapture';
import { createPaste } from '../share/privatebin';
import { saveOutput } from '../output';
import {
  listOutputFiles,
  getOutputDir,
  buildSafeFileNameFromTitle,
  buildSnapshotFileName,
  getUniquePath,
} from '../files';
import { loadLanguageData } from '../i18n';
import { FlowManager } from '../flow';
import { loadRecipientDirectory } from '../flow/botRecipientDirectory';
import { appQueueState, type QueueManager } from '../queueManager';
import type { TelegramRuntime } from '../telegram';
import type { LineRuntime } from '../line';
import type { SocketBotRuntimes } from './socketBotSetup';
import type { YobiControlHost } from '../yobiControl/yobiControlHost';

export function broadcastMergedQueueState(queue: QueueManager, flowManager: FlowManager | null): void {
  const state = appQueueState(queue, flowManager);
  sendToRenderer(IPC.QUEUE_UPDATE, state);
  sendToRenderer(IPC.STATUS, state.status);
}

/** What the Yobi connector reaches of the flows and the queue (`yobiControl/yobiControlHost.ts`). */
export function yobiControlHostFor(flowManager: FlowManager, queue: QueueManager): YobiControlHost {
  return {
    listFlows: () => flowManager.getAll(),
    setFlowsEnabled: async (ids, enabled) => {
      const before = new Map(flowManager.getAll().map((flow) => [flow.id, flow.enabled]));
      const flows = await flowManager.setEnabledMany([...ids], enabled);
      const changed = flows.filter((flow) => ids.includes(flow.id) && before.get(flow.id) !== flow.enabled);
      for (const flow of changed) sendToRenderer(IPC.FLOW_UPDATED, flow);
      return changed.map((flow) => flow.id);
    },
    queueSize: () => appQueueState(queue, flowManager).total,
  };
}

export function initFlowManager(deps: {
  queue: QueueManager;
  telegramRuntime: TelegramRuntime;
  lineRuntime: LineRuntime;
  socketBots: SocketBotRuntimes;
}): FlowManager {
  const { queue, telegramRuntime, lineRuntime, socketBots } = deps;

  const flowManager = new FlowManager({
    getWorkerWin,
    ensureWorkerWin: () => ensureWorkerWindow(config.targetUrl),
    getTargetUrl: () => config.targetUrl,
    getResponseTimeoutMs: () => config.responseTimeout,
    sendTelegramMessage: async (chatId, text, extras) => {
      await telegramRuntime.sendProactive(chatId, text, extras);
    },
    deleteTelegramMessage: (chatId, messageId) => telegramRuntime.deleteMessage(chatId, messageId),
    telegramStickers: () => telegramRuntime.stickerApi(),
    sendTelegramFile: async (chatId, filePath, sendAs, caption, authorizedPaths, extras) => {
      await telegramRuntime.sendProactiveFile(chatId, filePath, sendAs, caption, authorizedPaths, extras);
    },
    editTelegramVideo: (chatId, messageId, filePath, caption, authorizedPaths, extras) => (
      telegramRuntime.editProactiveVideo(chatId, messageId, filePath, caption, authorizedPaths, extras)
    ),
    sendTelegramAlbum: async (chatId, filePaths, caption, authorizedPaths, replyTo) => {
      await telegramRuntime.sendProactiveAlbum(chatId, filePaths, caption, authorizedPaths, replyTo);
    },
    sendLineMessage: async (userId, text) => {
      await lineRuntime.sendProactive(userId, text);
    },
    sendLineImage: async (userId, imageUrl) => {
      await lineRuntime.sendProactiveImage(userId, imageUrl);
    },
    sendLineVideo: async (userId, videoUrl, previewUrl) => {
      await lineRuntime.sendProactiveVideo(userId, videoUrl, previewUrl);
    },
    sendLineCarousel: async (userId, items, altText) => {
      await lineRuntime.sendProactiveCarousel(userId, items, altText);
    },
    sendLineMenu: async (userId, menu) => {
      await lineRuntime.sendProactiveMenu(userId, menu);
    },
    getLinePairedUsers: () => config.line.pairing.pairedUsers,
    sendSocketBot: (platform, chatId, message) => socketBots[platform].sendWhenReady(chatId, message),
    getSocketBotPairedUsers: (platform) => config[platform].pairing.pairedUsers,
    captureMarkdown: async (payload, format, background, options) => {
      const requestedFileName = (options?.fileName ?? '').trim();
      const fileStem = requestedFileName ? buildSafeFileNameFromTitle(requestedFileName) : buildSnapshotFileName();
      const resultDoc = await captureMarkdownDocument({
        payload,
        options: {
          mode: 'save',
          format,
          fileName: fileStem,
          showPrompt: options?.showPrompt ?? false,
          showContent: options?.showContent ?? true,
          showProvider: options?.showProvider ?? false,
          showTimestamp: options?.showTimestamp ?? false,
          showTokens: false,
          cardLayout: 'document',
          pixelRatio: options?.pixelRatio ?? 1,
          zip: options?.zip === true,
          width: options?.width ?? DEFAULT_CAPTURE_WIDTH,
          margin: options?.margin,
          // A flow card wears the same Card style opacity as every other export unless the step says.
          cardOpacity: options?.cardOpacity ?? config.captureSettings.cardOpacity,
          background,
          cardTheme: options?.cardTheme ?? 'dark',
        },
      });
      // Stopped while the card was rendering: nothing asks for this file any more.
      options?.signal?.throwIfAborted();
      const outputDir = await getOutputDir();
      const wantsZip = options?.zip === true;
      const filePath = await getUniquePath(
        path.join(outputDir, `${fileStem}.${wantsZip ? 'zip' : resultDoc.ext}`),
        '',
      );
      await fs.writeFile(
        filePath,
        wantsZip ? zipSingleFile(resultDoc.buffer, `${fileStem}.${resultDoc.ext}`) : resultDoc.buffer,
      );
      return filePath;
    },
    captureScreen: (format, targetDir) => captureScreenToFile(format, targetDir),
    getShareSettings: () => config.share,
    createShareLink: (markdown, opts) => createPaste(config.share.instanceUrl, markdown, opts),
    getPairedUsers: () => config.telegram.pairing.pairedUsers,
    // A saved flow is the user's (another admin's that acts as them is kept off until reviewed),
    // so a name in its LINE PC step may be any group or friend LINE PC has.
    getBotRecipients: () => loadRecipientDirectory({ lineSelfChats: true }),
    onSaveHistory: async ({ prompt, response, providerLabel }) => {
      const outputDir = await getOutputDir();
      const langData = await loadLanguageData(config.locale);
      const providerHeaderLabel = langData?.['md.provider'] ?? 'Provider';
      const promptLabel = langData?.['md.prompt'] ?? 'Prompt';
      const responseLabel = langData?.['md.response'] ?? 'Response';
      const timestampLabel = langData?.['md.timestamp'] ?? 'Time';
      const fallbackTitle = prompt.trim().replace(/\s+/g, ' ').slice(0, 70);
      await saveOutput({
        prompt,
        response,
        outputDir,
        // Filed with the other flow results, out of the way of the user's own conversations.
        folder: SYSTEM_FOLDERS.flows,
        title: fallbackTitle || 'Flow',
        provider: providerLabel,
        promptLabel,
        responseLabel,
        timestampLabel,
        providerLabel: providerHeaderLabel,
      });
      const files = await listOutputFiles();
      sendToRenderer(IPC.FILE_LIST, files);
    },
  });

  flowManager.setQueueChangeCallback(() => {
    broadcastMergedQueueState(queue, flowManager);
  });

  flowManager.setOnBotCommandsChanged(() => {
    void telegramRuntime.refreshBotCommands();
  });

  void flowManager.init().then(() => {
    if (flowManager.getBotCommands().length > 0) {
      void telegramRuntime.refreshBotCommands();
    }
  });

  return flowManager;
}
