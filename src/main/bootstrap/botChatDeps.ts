import { BOT_MODEL_VARIABLE } from '../../shared/builtinFlows';
import { BOT_PLATFORM_NAMES } from '../../shared/types';
import type { BotPlatform } from '../../shared/types';
import {
  botAnalyzeAllowed,
  botBuiltinAllowed,
  botChatAllowed,
  botDownloadAllowed,
  botFlowAdminAllowed,
  isBotGroupPending,
  isBotUserBlocked,
} from '../botPermissions';
import { currentLinkSiteFilter } from '../linkRecognition';
import { markBotReachable, markBotUnreachable, recordBotContact, recordBotUse } from '../botDirectory';
import { config, getHiddenSources } from '../config';
import { resolveLlmDirectTarget } from '../providerCommands';
import { createTaskId, sendLog } from '../helpers';
import { getLangCache } from '../i18n';
import { clearBotConversation } from '../botConversations';
import { resolveBotCommands } from './botCommands';
import {
  botChatKey,
  clearPendingAgentAsk,
  hasPendingAgentAsk,
  markAgentAskDelivered,
  resumeBotAgentAsk,
  runBotBuiltinCommand,
  takePendingAgentAnswer,
} from '../botBuiltinCommands';
import type { BotChatEvent, BotChatRouterDeps, BotFlowCommandResult } from '../botChat/types';
import { botRunKey, botRunWatch } from '../botChat/activeRuns';
import type { FlowManager } from '../flow';
import { flowAsBotWork } from './botFlowWork';

type PlatformOwned = 'platform' | 'output' | 'pace' | 'ownerCommands' | 'isPairedUser' | 'consumePairingCode'
  | 'onPairingRequest' | 'onCodePaired' | 'onGroupJoined';

export type SharedBotChatDeps<E extends BotChatEvent> = Omit<BotChatRouterDeps<E>, PlatformOwned>;

export function botChatDeps<E extends BotChatEvent>(
  platform: BotPlatform,
  getFlowManager: () => FlowManager | null,
): SharedBotChatDeps<E> {
  const name = BOT_PLATFORM_NAMES[platform];
  const builtinDeps = { getFlowManager, getStrings: getLangCache };
  const watchOf = (chatId: string, userId: string) => {
    const watch = botRunWatch(botRunKey(platform, chatId, userId));
    return watch ? { watch } : {};
  };
  return {
    onLog: (message) => sendLog(message),
    getStrings: () => getLangCache(),
    imageToolsEnabled: () => config.builtinCommands.imageToolsEnabled !== false,
    getLlmDirect: () => resolveLlmDirectTarget(config[platform].llmDirect, getHiddenSources()),
    getProviderCommands: () => resolveBotCommands(getFlowManager).providers,
    getByokCommands: () => resolveBotCommands(getFlowManager).byok,
    getBuiltinCommands: () => resolveBotCommands(getFlowManager).builtins,
    onBuiltinCommand: (key, input, targetUrl, chatId, userId, run) => runBotBuiltinCommand(
      builtinDeps,
      { key, input, targetUrl, chatKey: botChatKey(platform, chatId, userId), ...run, ...watchOf(chatId, userId) },
    ),
    canUseBuiltin: (key, chatId, userId) => botBuiltinAllowed(platform, key, userId, chatId),
    canUseDownloader: (chatId, userId) => botDownloadAllowed(platform, userId, chatId),
    canAnalyze: (chatId, userId) => botAnalyzeAllowed(platform, userId, chatId),
    linkSites: currentLinkSiteFilter,
    canChat: (chatId, userId) => botChatAllowed(platform, userId, chatId),
    isFlowAdmin: (chatId, userId) => botFlowAdminAllowed(platform, userId, chatId),
    isBlocked: (userId) => isBotUserBlocked(platform, userId),
    isGroupPending: (chatId) => isBotGroupPending(platform, chatId),
    onUse: (user, chatId) => {
      void recordBotUse({ platform, id: user.userId, ...(user.displayName ? { firstName: user.displayName } : {}) }, chatId)
        .catch(() => undefined);
    },
    onGroupSeen: (group) => {
      void recordBotContact({ platform, kind: 'chat', id: group.chatId, ...(group.title ? { title: group.title } : {}) })
        .then(() => markBotReachable(platform, 'chat', group.chatId))
        .catch(() => undefined);
    },
    onGroupLeft: (chatId) => {
      void markBotUnreachable(platform, 'chat', chatId, 'removed').catch(() => undefined);
    },
    onAgentAnswer: async (answer, chatId, userId) => {
      const chatKey = botChatKey(platform, chatId, userId);
      const pending = takePendingAgentAnswer(chatKey);
      if (!pending) return null;
      return resumeBotAgentAsk(builtinDeps, { runId: pending.runId, answer, chatKey, numbered: pending.numbered, ...watchOf(chatId, userId) });
    },
    hasPendingAgentAsk: (chatId, userId, sent) => hasPendingAgentAsk(botChatKey(platform, chatId, userId), sent),
    onAgentAskDelivered: (chatId, userId) => markAgentAskDelivered(botChatKey(platform, chatId, userId)),
    onDropAgentAsk: (chatId, userId) => clearPendingAgentAsk(botChatKey(platform, chatId, userId)),
    onNewConversation: (chatId, userId) => clearBotConversation(botChatKey(platform, chatId, userId)),
    getFlowCommands: () => getFlowManager()?.getBotCommands() ?? [],
    onFlowCommand: async (flowId, inputVariable, input, userId, chatId, messageId) => {
      const flowManager = getFlowManager();
      if (!flowManager) {
        return { taskId: createTaskId(), result: Promise.resolve({ success: false }) };
      }
      const notRun = (error: string, displayError?: string, aborted?: true) => (
        { taskId: createTaskId(), result: Promise.resolve({ success: false, error, displayError, aborted }) }
      );
      const asked = { platform, flowId, inputVariable, input, userId, chatId };
      return flowAsBotWork<BotFlowCommandResult>(asked, flowManager, notRun, (signal, refused) => {
        const extraContext: Record<string, string> = {
          [inputVariable]: input,
          'bot.triggerChatId': chatId,
          'bot.triggerUserId': userId,
          'bot.triggerPlatform': platform,
          ...(messageId ? { 'bot.triggerMessageId': messageId } : {}),
          [BOT_MODEL_VARIABLE]: resolveLlmDirectTarget(config[platform].llmDirect, getHiddenSources()).targetUrl,
        };
        const execution = flowManager.queueExecutionWithId(flowId, extraContext, 'bot', undefined, signal, undefined, refused);
        sendLog(`[Flow] ${name} command triggered flow ${flowId} for user ${userId} with input: ${input}`);
        return execution;
      });
    },
  };
}
