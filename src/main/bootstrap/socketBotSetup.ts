import { IPC, SOCKET_BOT_PLATFORMS, SOCKET_BOT_SECRET_FIELDS } from '../../shared/types';
import type { SocketBotPlatform } from '../../shared/types';
import { notifyBotGroupJoined, noteBotPairingRequest, registerBotPairer } from '../botPermissions';
import { clearBotPairingRequest, listBotContacts } from '../botDirectory';
import { config, getHiddenSources } from '../config';
import { botEnabledFor, normalizeLineAccounts, pcInUse } from '../../shared/lineAccountsConfig';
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
import { onLineAccountsRenamed, onLineReaderSwitched } from '../line/readerSwitch';
import { getLineBotUserId } from '../lineBridge';
import { deliverChatMessage, heardChats, heardLineAccounts, onHeardChatsChanged, setLineAccountsOff } from '../flow/messageTriggers';
import { transcribeRecording } from '../recordings/transcribe';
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
    freshLogin: async (id) => {
      if (!botEnabledFor(normalizeLineAccounts(config.lineAccounts), id)) return;
      const { getSharedLineAccounts } = await import('../line/sharedService');
      for (const note of await getSharedLineAccounts().ensureFresh(id)) sendLog(`[lineSelf] before a flow's message: ${note}`);
    },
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
    transcribe: (file, signal) => transcribeRecording(file, signal, 'LINE PC'),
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
  const { getSharedLineAccounts, getSharedLineService } = await import('../line/sharedService');
  const settings = normalizeLineAccounts(config.lineAccounts);
  const pcTokens = async (): Promise<string[]> => (await import('../line/tokenExtractor')).extractAccessTokens();
  const registry = getSharedLineAccounts();
  const { LineService } = await import('../line/lineService');
  const { NativeBacking } = await import('../line/nativeBacking');
  let accounts: readonly LineAccountInfo[];
  let whole = true;
  try {
    accounts = await registry.listWhole();
  } catch (err: unknown) {
    sendLog(`[lineSelf] could not list the LINE accounts; answering in LINE for PC alone: ${err instanceof Error ? err.message : String(err)}`);
    whole = false;
    accounts = await registry.list().catch(() => (pcInUse(settings) ? [PC_INFO] : []));
    (await import('../line/lineFollows')).lineLoginsUnlisted();
  }
  const own = new Map<string, LineSelfService>();
  const loginService = (id: string): LineSelfService => {
    const service = own.get(id) ?? new LineService(new NativeBacking(id));
    own.set(id, service);
    return service;
  };
  const sendsAs: LineSelfAccountSource['sendsAs'] = async () => {
    const { login } = await registry.pcNow();
    return login ? { id: login.id, service: async () => loginService(login.id) } : null;
  };
  const sources = botAccountSources(accounts, settings, (a, name) => (a.kind === 'pc'
    ? { id: PC_ACCOUNT, name, service: async () => getSharedLineService(), scanTokens: pcTokens, sendsAs }
    : botService(a.id, name, () => new LineService(new NativeBacking(a.id)))));
  return whole ? sources : { ...sources, partial: true };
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
  let sources: import('../lineSelf/messageSources').LineMessageSources | null = null;
  const refresh = async (automatic: boolean): Promise<void> => {
    if (!sources) {
      if (heardLineAccounts().length === 0) return;
      const { LineMessageSources } = await import('../lineSelf/messageSources');
      const logins = new Map<string, import('../lineSelf/messageSource').LineMessageService>();
      sources ??= new LineMessageSources({
        connectorOn: () => config.lineReaderEnabled,
        pcOn: () => process.platform === 'win32' && pcInUse(config.lineAccounts),
        accounts: async () => {
          const registry = (await import('../line/sharedService')).getSharedLineAccounts();
          const [accounts, follows] = await Promise.all([registry.listWhole(), registry.follows().catch(() => [])]);
          const ended = new Set(follows.filter((follow) => follow.ended).map((follow) => follow.account));
          return accounts.map((account) => (ended.has(account.id) ? { ...account, ended: true } : account));
        },
        service: async (id) => {
          if (id === PC_ACCOUNT) return (await import('../line/sharedService')).getSharedLineService();
          const [{ LineService }, { NativeBacking }] = await Promise.all([import('../line/lineService'), import('../line/nativeBacking')]);
          const service = logins.get(id) ?? new LineService(new NativeBacking(id));
          logins.set(id, service);
          return service;
        },
        scanTokens: async () => (await import('../line/tokenExtractor')).extractAccessTokens(),
        sentByYobi: (id) => runtime.sentByYobi(id),
        botUserId: getLineBotUserId,
        heardAccounts: heardLineAccounts,
        heardChats: (account) => heardChats('lineSelf', account),
        deliver: deliverChatMessage,
        onOff: setLineAccountsOff,
        onLog: sendLog,
      });
    }
    await sources.refresh(automatic);
  };
  const kick = (automatic = false): void => { void refresh(automatic).catch((err: unknown) => sendLog(`[lineMessages] ${err instanceof Error ? err.message : String(err)}`)); };
  onHeardChatsChanged(() => kick());
  onLineReaderSwitched(() => kick());
  onLineAccountsRenamed(() => kick());
  onLineLoginEnded(() => kick(true));
  kick();
}
