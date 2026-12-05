import { IPC, SOCKET_BOT_PLATFORMS, SOCKET_BOT_SECRET_FIELDS } from '../../shared/types';
import type { SocketBotPlatform } from '../../shared/types';
import { notifyBotGroupJoined, noteBotPairingRequest, registerBotPairer } from '../botPermissions';
import { clearBotPairingRequest, listBotContacts } from '../botDirectory';
import { config, getHiddenSources } from '../config';
import { pcInUse } from '../../shared/lineAccountsConfig';
import { uploadFallbackUrl } from '../botChat/attachmentPlan';
import { sweepOrphanTempAttachments } from '../botChat/mediaTemp';
import { sendActionNeededNotification, sendLog, sendToRenderer } from '../helpers';
import { getLangCache, t } from '../i18n';
import { botChatKey, markAgentAskShown, pendingAgentAskRunId } from '../botBuiltinCommands';
import type { BotChatEvent } from '../botChat/types';
import type { SocketBotRuntime, SocketBotRuntimeDeps } from '../botChat/socketRuntime';
import {
  announceSocketBotRuntime,
  consumeSocketBotPairingCode,
  isSocketBotPairedUser,
  pairSocketBotUserWithoutCode,
  setSocketBotRuntimeSnapshot,
  socketBotSecret,
} from '../socketBotBridge';
import { DiscordRuntime } from '../discord/runtime';
import type { DiscordTextEvent } from '../discord/events';
import { SlackRuntime } from '../slack/runtime';
import type { SlackTextEvent } from '../slack/events';
import { isLineDirectChat } from '../lineSelf/chats';
import { parseLineSelfChatKey, PC_ACCOUNT } from '../lineSelf/accountKeys';
import { botAccountSources, type LineSelfAccounts, type LineSelfAccountSource } from '../lineSelf/accountWatchers';
import type { LineAccountInfo } from '../line/lineAccountResolve';
import { onLineLoginEnded } from '../line/loginEnded';
import { pairLineSelfOwner } from '../lineSelf/owner';
import { LineSelfRuntime, type LineSelfService, type LineSelfTextEvent } from '../lineSelf/runtime';
import { onLineReaderSwitched } from '../line/readerSwitch';
import { getLineBotUserId } from '../lineBridge';
import { deliverChatMessage, heardChats, onHeardChatsChanged } from '../flow/messageTriggers';
import { botChatDeps } from './botChatDeps';
import { lineSelfAdminSource } from './lineSelfAdmin';
import type { FlowManager } from '../flow';

export type SocketBotRuntimes = Readonly<Record<SocketBotPlatform, SocketBotRuntime<BotChatEvent>>>;

function socketDeps<E extends BotChatEvent>(platform: SocketBotPlatform, getFlowManager: () => FlowManager | null): SocketBotRuntimeDeps<E> {
  return {
    ...botChatDeps<E>(platform, getFlowManager),
    getEnabled: () => config[platform].enabled,
    getSecrets: () => Object.fromEntries(SOCKET_BOT_SECRET_FIELDS[platform].map((field) => [field, socketBotSecret(platform, field)])),
    isPairedUser: (userId) => isSocketBotPairedUser(platform, userId),
    consumePairingCode: (code, user) => consumeSocketBotPairingCode(platform, code, user),
    pairWithoutCode: (user) => pairSocketBotUserWithoutCode(platform, user),
    onCodePaired: (_code, userId) => {
      void clearBotPairingRequest(platform, userId).catch(() => undefined);
      announceSocketBotRuntime(platform);
    },
    notePairingRequest: async ({ userId, displayName }, group) => {
      const told = await noteBotPairingRequest(platform, { userId, ...(displayName ? { firstName: displayName } : {}) }, new Date(), group);
      announceSocketBotRuntime(platform);
      return told;
    },
    pendingAgentAskRunId: (chatId, userId) => pendingAgentAskRunId(botChatKey(platform, chatId, userId)),
    onAgentAskShown: (chatId, userId, shown) => markAgentAskShown(botChatKey(platform, chatId, userId), shown),
    onPendingGroupAddressed: (group) => {
      if (notifyBotGroupJoined(platform, { id: group.chatId, ...(group.title ? { title: group.title } : {}) })) {
        sendLog(`[${platform}] addressed in ${group.chatId}, which waits for approval`);
      }
    },
    onRuntime: (snapshot) => {
      setSocketBotRuntimeSnapshot(snapshot);
      sendToRenderer(IPC.SOCKET_BOT_RUNTIME, snapshot);
    },
  };
}

function registerPairer(platform: SocketBotPlatform, runtime: SocketBotRuntime<BotChatEvent>): void {
  registerBotPairer(platform, async (profile) => {
    const outcome = await runtime.pairWithoutCode({
      userId: profile.userId,
      ...(profile.firstName ? { displayName: profile.firstName } : {}),
    });
    if (outcome === 'paired') announceSocketBotRuntime(platform);
    return outcome;
  });
}

function createLineSelfRuntime(getFlowManager: () => FlowManager | null): LineSelfRuntime {
  const shared = socketDeps<LineSelfTextEvent>('lineSelf', getFlowManager);
  void sweepOrphanTempAttachments().then((removed) => {
    if (removed > 0) sendLog(`[lineSelf] swept ${removed} orphaned media temp file(s)`);
  });
  return new LineSelfRuntime({
    ...shared,
    onGroupSeen: (group) => {
      if (!isLineDirectChat(parseLineSelfChatKey(group.chatId).chatId)) shared.onGroupSeen?.(group);
    },
    readerEnabled: () => config.lineReaderEnabled,
    service: async () => (await import('../line/sharedService')).getSharedLineService(),
    scanTokens: async () => (await import('../line/tokenExtractor')).extractAccessTokens(),
    coreProblem: async () => (await import('../line/nativeLineCore')).nativeCoreProblem(),
    accounts: lineSelfAccounts,
    followEnded: onLineLoginEnded,
    loginEnded: (name) => {
      const strings = getLangCache();
      sendActionNeededNotification(
        t(strings, 'bot.lineSelf.loginEnded.title'),
        t(strings, 'bot.lineSelf.loginEnded', { name }),
        'warning',
        { id: 'open-bot-settings', label: t(strings, 'bot.group.notify.action') },
      );
    },
    pictureFile: async (url) => (await import('../lineSelf/pictures')).appLinePictureFile(url, sendLog),
    photoFile: async (file) => (await import('../lineSelf/pictures')).appLinePhotoFile(file, sendLog),
    uploadFallbackUrl: () => uploadFallbackUrl(getHiddenSources()),
    appModelUrl: () => config.targetUrl,
    ensureOwner: async (owner) => {
      if (await pairLineSelfOwner(owner)) sendLog(`[lineSelf] paired ${owner.userId} as your own account`);
    },
    knownChats: async () => (await listBotContacts({ platform: 'lineSelf', kind: 'chat' }))
      .filter((contact) => contact.reachability !== 'removed')
      .map((contact) => contact.id),
    liveChat: async (key) => {
      if (!config.lineReaderEnabled) return null;
      const { account, chatId } = parseLineSelfChatKey(key);
      if (account === PC_ACCOUNT && (process.platform !== 'win32' || !pcInUse(config.lineAccounts))) return null;
      const [{ lineTargetStore }, { findLineSelfTarget }] = await Promise.all([
        import('../lineSelf/targetStore'),
        import('../lineSelf/targets'),
      ]);
      return findLineSelfTarget(await lineTargetStore(account), chatId);
    },
    admin: lineSelfAdminSource(),
  });
}

function botService(id: string, name: string, make: () => LineSelfService): LineSelfAccountSource {
  const own = make();
  return { id, name, service: async () => own, scanTokens: async () => [] };
}

const PC_INFO: LineAccountInfo = { id: PC_ACCOUNT, kind: 'pc', me: '', email: '', name: '', label: '', handle: PC_ACCOUNT, signedOut: false, conflict: false };

async function lineSelfAccounts(): Promise<LineSelfAccounts> {
  const [{ getSharedLineAccounts, getSharedLineService }, { normalizeLineAccounts }] = await Promise.all([
    import('../line/sharedService'),
    import('../../shared/lineAccountsConfig'),
  ]);
  const settings = normalizeLineAccounts(config.lineAccounts);
  const pcTokens = async (): Promise<string[]> => (await import('../line/tokenExtractor')).extractAccessTokens();
  const registry = getSharedLineAccounts();
  const { LineService } = await import('../line/lineService');
  const { NativeBacking } = await import('../line/nativeBacking');
  let accounts: readonly LineAccountInfo[];
  try {
    accounts = await registry.list();
  } catch (err: unknown) {
    sendLog(`[lineSelf] could not list the LINE accounts; answering in LINE for PC alone: ${err instanceof Error ? err.message : String(err)}`);
    accounts = pcInUse(settings) ? [PC_INFO] : [];
  }
  return botAccountSources(accounts, settings, (a, name) => (a.kind === 'pc'
    ? { id: PC_ACCOUNT, name, service: async () => getSharedLineService(), scanTokens: pcTokens }
    : botService(a.id, name, () => new LineService(new NativeBacking(a.id)))));
}

export function createSocketBotRuntimes(deps: { getFlowManager: () => FlowManager | null }): SocketBotRuntimes {
  const runtimes: SocketBotRuntimes = {
    discord: new DiscordRuntime(socketDeps<DiscordTextEvent>('discord', deps.getFlowManager)) as unknown as SocketBotRuntime<BotChatEvent>,
    slack: new SlackRuntime(socketDeps<SlackTextEvent>('slack', deps.getFlowManager)) as unknown as SocketBotRuntime<BotChatEvent>,
    lineSelf: createLineSelfRuntime(deps.getFlowManager) as unknown as SocketBotRuntime<BotChatEvent>,
  };
  for (const platform of SOCKET_BOT_PLATFORMS) registerPairer(platform, runtimes[platform]);
  onLineReaderSwitched(() => { void runtimes.lineSelf.reconnect(); });
  startLineMessageSource(runtimes.lineSelf as unknown as LineSelfRuntime);
  return runtimes;
}

function startLineMessageSource(runtime: LineSelfRuntime): void {
  let source: import('../lineSelf/messageSource').LineMessageSource | null = null;
  const refresh = async (): Promise<void> => {
    if (!source) {
      if (heardChats('lineSelf').length === 0) return;
      const { LineMessageSource } = await import('../lineSelf/messageSource');
      source ??= new LineMessageSource({
        enabled: () => config.lineReaderEnabled && process.platform === 'win32' && pcInUse(config.lineAccounts),
        service: async () => (await import('../line/sharedService')).getSharedLineService(),
        scanTokens: async () => (await import('../line/tokenExtractor')).extractAccessTokens(),
        sentByYobi: (id) => runtime.sentByYobi(id),
        botUserId: getLineBotUserId,
        heard: () => heardChats('lineSelf'),
        deliver: deliverChatMessage,
        onLog: sendLog,
      });
    }
    await source.refresh();
  };
  const kick = (): void => { void refresh().catch((err: unknown) => sendLog(`[lineMessages] ${err instanceof Error ? err.message : String(err)}`)); };
  onHeardChatsChanged(kick);
  onLineReaderSwitched(kick);
  kick();
}
