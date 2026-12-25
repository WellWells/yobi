import { Bot } from 'grammy';
import type {
  BotLlmDirectConfig,
  FlowExecutionResult,
  TelegramChannel,
  TelegramPairingState,
  TelegramReplyTarget,
  TelegramRuntimeSnapshot,
  TelegramRuntimeStatus,
} from '../../shared/types';
import { Mutex } from '../flow/lanes';
import type { LinkSiteFilter } from '../../shared/linkRecognition';
import { createPairingBridge } from './dmPolicy';
import type { PairingBridge, PairingUserProfile } from './dmPolicy';
import { attachChannelDiscovery, forgetChannel } from './channels';
import { attachChannelDirectMessagesFilter } from './channelDirectMessages';
import { collectDirectoryCandidates, runDirectoryBackfill } from './directory';
import type { DirectorySources } from './directory';
import { attachPresenceTracking } from './presence';
import {
  forgetBotChat,
  markBotReachable,
  markBotUnreachable,
  recordBotContact,
  trackBotSend,
  type BotContactKind,
} from '../botDirectory';
import {
  attachTelegramHandlers,
  syncPrivateCommands,
  type CommandMenuOptions,
  type MenuAccountAccess,
  type TelegramContext,
  type TelegramTaskRequest,
} from './commands';
import type { MediaIntake } from './mediaIntake';
import type { TelegramBuiltinRequest } from './commandHandlers';
import { sharedGroupChatLog } from './groupChatArchive';
import { createBotRequestPace } from '../botRequestPace';
import type { ResolvedBuiltinCommand, ResolvedProviderCommand } from '../providerCommands';
import type { BotBuiltinCommandKey, BotRunKind } from '../../shared/types';
import type { BotCommandAccessMode } from '../../shared/botCommandAccess';
import type { AgentAskShown, BotBuiltinRunResult, BotMessageSent } from '../botBuiltinCommands';
import { t } from '../i18n';
import { getErrorMessage } from './errors';
import * as messaging from './messaging';
import { editProactiveText } from './editText';
import { editProactiveVideo } from './editVideo';
import type { PressedMessage } from './pressedMessage';
import { stoppableContext } from './stoppableContext';
import type { BotSendExtras, TelegramSendAs } from '../flow/types';
import type { TelegramStickerApi } from '../stickerStore/telegramSet';
import { stickerApiOf, telegramOwnerId } from './stickerSets';
import { clearFlowButtons } from './flowButtons';
import { clearAskButtons, clearRetiredButtons, retireAskButtons } from './askButtons';
import { clearMemoryUndoButtons } from './memoryUndo';
import { TelegramCallbackRouter } from './callbackRouter';
import { offerGroupApproval } from './groupAdmin';
import type { GroupAdminDeps, GroupAdminSource } from './groupAdmin';
import type { AccountAdminDeps } from './accountAdmin';
import type { InviteDeps } from './inviteAdmin';
import { InviteIssuers, tellInviteIssuer } from './inviteIssuers';
import type { TelegramMessagingContext } from './messaging';
import { telegramFetchCompat } from './fetchCompat';
import { sendAnswerToTelegram, sendLeadPhotos, type AnswerSender } from '../chat/answerPictures';
import { createTelegramRunStatus, type TelegramRunStatus } from './runStatus';
import { beginBotRun, botRunKey } from '../botChat/activeRuns';
import { isStillTold, type BotWork } from '../botChat/botWork';
import { BotRetry, connectWithin } from '../botChat/botRetry';
import { answerBeforeList } from '../botChat/videoList';
import type { AgentRunWatch } from '../chat/agentCommand';
import type { StepProgress } from '../../shared/stepProgress';

export interface TelegramRuntimeDeps {
  getEnabled: () => boolean;
  getToken: () => string;
  getAllowGroupCommands: () => boolean;
  getLlmDirect: () => BotLlmDirectConfig;
  getPairing: () => TelegramPairingState;
  savePairing: (next: TelegramPairingState) => void;
  grantPairingDefaults?: (userId: number) => void;
  getChannels: () => TelegramChannel[];
  saveChannels: (next: TelegramChannel[]) => void;
  getDirectorySources: () => Promise<Omit<DirectorySources, 'channels' | 'pairedUserIds'>>;
  isAdminUser: (userId: number) => boolean;
  canUseBuiltin?: (key: BotBuiltinCommandKey, userId: number, chatId: number) => Promise<boolean>;
  canUseDownloader?: (userId: number, chatId: number) => Promise<boolean>;
  canAnalyze?: (userId: number, chatId: number) => Promise<boolean>;
  linkSites?: () => LinkSiteFilter;
  canChat?: (userId: number, chatId: number) => Promise<boolean>;
  isFlowAdmin?: (userId: number, chatId: number) => Promise<boolean>;
  isBlocked?: (userId: number) => boolean;
  isGroupPending?: (chatId: number) => boolean;
  onGroupJoined?: (group: { id: string; title?: string }) => void;
  groupAdmin?: GroupAdminSource;
  accountAdmin?: AccountAdminDeps;
  invites?: Omit<InviteDeps, 'rememberIssuer'>;
  onUse?: (user: PairingUserProfile, chatId: number) => void;
  getMenuAccess?: () => Promise<MenuAccountAccess[]>;
  onTaskRequest: (request: TelegramTaskRequest) => Promise<{ taskId: string } | null>;
  onStatusRequest: () => string;
  onRestartApp?: () => void;
  onLog: (message: string) => void;
  onRuntime: (snapshot: TelegramRuntimeSnapshot) => void;
  getStrings: () => Record<string, string>;
  imageToolsEnabled?: () => boolean;
  getProviderCommands: () => ResolvedProviderCommand[];
  getBuiltinCommands: () => ResolvedBuiltinCommand[];
  onBuiltinCommand: (
    key: BotRunKind,
    input: string,
    targetUrl: string,
    chatId: number,
    userId: number,
    onProgressText: (text: string) => void,
    chat?: Pick<TelegramBuiltinRequest, 'replyTo' | 'recentChat' | 'chatRecap' | 'modelNamed' | 'attachments'> & { conversation?: number; watch?: AgentRunWatch },
  ) => Promise<BotBuiltinRunResult>;
  onAgentAnswer: (
    answer: string,
    chatId: number,
    userId: number,
    onProgressText: (text: string) => void,
    watch?: AgentRunWatch,
  ) => Promise<BotBuiltinRunResult | null>;
  hasPendingAgentAsk: (chatId: number, userId: number, sent?: BotMessageSent) => boolean;
  pendingAgentAskRunId: (chatId: number, userId: number) => string | null;
  markAgentAskShown?: (chatId: number, userId: number, shown: AgentAskShown) => void;
  onDropAgentAsk: (chatId: number, userId: number) => void;
  onNewConversation: (chatId: number, userId: number) => Promise<boolean>;
  getFlowCommands?: () => Array<{
    flowId: string;
    command: string;
    description: string;
    inputVariable: string;
    access?: BotCommandAccessMode;
    allowedUserIds: string[];
  }>;
  onFlowCommand?: (
    flowId: string,
    inputVariable: string,
    input: string,
    userId: number,
    chatId: number,
    onProgress?: (progress: StepProgress) => void,
    messageId?: number,
    messageIsInput?: boolean,
    premium?: boolean,
    pressed?: PressedMessage,
  ) => Promise<{ taskId: string; result: Promise<FlowExecutionResult> }>;
  getEffectiveTargetUrl: () => string;
  getUploadFallbackUrl?: () => string;
  transcribe?: (file: string, signal: AbortSignal) => Promise<string>;
  getByokContextBudgetChars: () => number;
}

const REFUSED_KEYS: Readonly<Record<number, string>> = {
  401: 'telegram.runtime.tokenRejected',
  404: 'telegram.runtime.tokenRejected',
  409: 'telegram.runtime.conflict',
};

export class TelegramRuntime {
  private bot: Bot<TelegramContext> | null = null;
  private status: TelegramRuntimeStatus = 'idle';
  private botUsername = '';
  private readonly groupChat = sharedGroupChatLog();
  private readonly pace = createBotRequestPace();
  private readsAllGroupMessages: boolean | undefined;
  private readonly offeredGroups = new Set<string>();
  private readonly inviteIssuers = new InviteIssuers();
  private readonly pairingBridge: PairingBridge;
  private errorMessage = '';
  private currentToken = '';
  private currentAllowGroupCommands = false;
  private pollerActive = false;
  private loggedFailure = '';
  private readonly retry = new BotRetry({
    connect: () => this.sync(true).catch(() => undefined),
    isUp: () => Boolean(this.bot) && this.pollerActive,
  });
  private readonly lock = new Mutex();
  private mediaIntake: MediaIntake | null = null;
  private readonly msgCtx: TelegramMessagingContext;

  constructor(private readonly deps: TelegramRuntimeDeps) {
    this.msgCtx = {
      getBot: () => this.bot,
      isPollerActive: () => this.pollerActive,
      getStrings: () => this.deps.getStrings(),
      onLog: (message) => this.deps.onLog(message),
      onAgentAskShown: (target, shown) => this.deps.markAgentAskShown?.(target.chatId, target.userId, shown),
      pendingAgentAskRunId: (chatId, userId) => this.deps.pendingAgentAskRunId(chatId, userId),
      webpToJpeg: async (bytes, width, height, quality) => {
        const { webpAsJpeg } = await import('../line/lineImageCodec');
        return webpAsJpeg(bytes, width, height, quality);
      },
    };
    this.pairingBridge = createPairingBridge(
      () => this.deps.getPairing(),
      (next) => this.deps.savePairing(next),
      (user) => {
        void recordBotContact({
          platform: 'telegram',
          kind: 'user',
          id: String(user.userId),
          ...(user.username ? { username: user.username } : {}),
          ...(user.firstName ? { firstName: user.firstName } : {}),
          ...(user.lastName ? { lastName: user.lastName } : {}),
          pairedAt: new Date().toISOString(),
        }).catch(() => undefined);
        void this.refreshBotCommands();
      },
      (userId) => this.deps.grantPairingDefaults?.(userId),
    );
    this.emitRuntime();
  }

  pairWithoutCode(user: PairingUserProfile): 'paired' | 'alreadyPaired' | 'failed' {
    if (!Number.isSafeInteger(user.userId) || user.userId <= 0) return 'failed';
    if (!this.pairingBridge.pairWithoutCode(user)) return 'alreadyPaired';
    this.deps.onLog(`[telegram] ${user.userId} paired by a manager, without a code`);
    const bot = this.bot;
    if (bot && this.pollerActive) {
      void this.tracked(user.userId, () => bot.api.sendMessage(user.userId, t(this.deps.getStrings(), 'telegram.users.request.approvedDm')))
        .catch((err: unknown) => this.deps.onLog(`[telegram] could not tell ${user.userId} they were let in: ${getErrorMessage(err)}`));
    }
    return 'paired';
  }

  private afterCodePairing(bot: Bot<TelegramContext>, code: string, userId: number): void {
    const issuerId = this.inviteIssuers.take(code);
    const deps = this.deps.accountAdmin;
    if (issuerId === undefined || !deps) return;
    void tellInviteIssuer({
      issuerId,
      userId,
      deps,
      isManager: async (managerId) => (await this.deps.isFlowAdmin?.(managerId, managerId)) === true,
      send: (chatId, view) => bot.api.sendMessage(chatId, view.text, { reply_markup: view.keyboard }),
      strings: this.deps.getStrings(),
      onLog: this.deps.onLog,
    });
  }

  getSnapshot(): TelegramRuntimeSnapshot {
    return {
      status: this.status,
      botUsername: this.botUsername || undefined,
      readsAllGroupMessages: this.readsAllGroupMessages,
      errorMessage: this.errorMessage || undefined,
      updatedAt: new Date().toISOString(),
    };
  }

  private sendContext(signal: AbortSignal | undefined): TelegramMessagingContext {
    return signal ? stoppableContext(this.msgCtx, signal) : this.msgCtx;
  }

  ready(): Promise<void> {
    return this.retry.ready();
  }

  async sendProactive(chatId: number, text: string, extras?: BotSendExtras, signal?: AbortSignal): Promise<void> {
    await this.ready();
    await this.tracked(chatId, () => messaging.sendProactive(this.sendContext(signal), chatId, text, extras));
  }

  async sendProactiveFile(
    chatId: number,
    filePath: string,
    sendAs: TelegramSendAs,
    caption?: string,
    authorizedPaths?: string[],
    extras?: BotSendExtras,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => messaging.sendProactiveFile(
      this.sendContext(signal), chatId, filePath, sendAs, caption, authorizedPaths, extras,
    ));
  }

  async editProactiveVideo(chatId: number, messageId: number, filePath: string, caption?: string, authorizedPaths?: string[], extras?: BotSendExtras, signal?: AbortSignal): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => editProactiveVideo(this.sendContext(signal), chatId, messageId, filePath, caption, authorizedPaths, extras));
  }

  async editProactiveText(chatId: number, messageId: number, text: string, extras?: BotSendExtras, signal?: AbortSignal): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => editProactiveText(this.sendContext(signal), chatId, messageId, text, extras));
  }

  async sendProactiveAlbum(chatId: number, filePaths: string[], caption?: string, authorizedPaths?: string[], replyTo?: number, signal?: AbortSignal, imageCompression?: string, asFiles?: boolean): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => messaging.sendProactiveAlbum(this.sendContext(signal), chatId, filePaths, caption, authorizedPaths, replyTo, imageCompression, asFiles));
  }

  stickerApi(): TelegramStickerApi {
    return stickerApiOf(this.bot?.api ?? null, this.botUsername, telegramOwnerId);
  }

  async deleteMessage(chatId: number, messageId: number): Promise<boolean> {
    const api = this.bot?.api;
    if (!api) return false;
    return api.deleteMessage(chatId, messageId).then(() => true, () => false);
  }

  answering(signal: AbortSignal): AnswerSender {
    return this.answerSender(this.sendContext(signal));
  }

  private answerSender(mctx: TelegramMessagingContext): AnswerSender {
    return {
      sendTaskSuccess: (target, response, notes) => this.tracked(target.chatId, () => messaging.sendTaskSuccess(mctx, target, response, notes)),
      sendPictureReply: (target, files, caption) => this.tracked(target.chatId, () => messaging.sendPictureReply(mctx, target, files, caption)),
      sendDocumentReply: (target, file, caption) => this.tracked(target.chatId, () => messaging.sendDocumentReply(mctx, target, file, caption)),
      sendProactiveFile: async (chatId, file, sendAs, caption, authorized) => {
        await this.ready();
        await this.tracked(chatId, () => messaging.sendProactiveFile(mctx, chatId, file, sendAs, caption, authorized));
      },
      sendProactiveAlbum: async (chatId, files, caption, authorized, replyTo) => {
        await this.ready();
        await this.tracked(chatId, () => messaging.sendProactiveAlbum(mctx, chatId, files, caption, authorized, replyTo));
      },
    };
  }

  private async tracked<T>(chatId: number, send: () => Promise<T>): Promise<T> {
    const kind: BotContactKind = chatId < 0 ? 'chat' : 'user';
    return trackBotSend('telegram', kind, String(chatId), send);
  }

  async syncWithConfig(): Promise<void> {
    await this.sync(false);
  }

  async reconnect(): Promise<void> {
    this.currentToken = '';
    this.retry.stop();
    await this.sync(false);
  }

  private sync(automatic: boolean): Promise<void> {
    return this.retry.track(this.lock.runExclusive(async () => {
      const enabled = this.deps.getEnabled();
      const token = this.deps.getToken().trim();
      const allowGroupCommands = this.deps.getAllowGroupCommands();
      const s = this.deps.getStrings();
      if (!enabled || !token) {
        if (enabled) this.deps.onLog('[telegram] not started: switched on but no bot token is saved (or it could not be read)');
        this.retry.stop();
        this.loggedFailure = '';
        await this.stopInternal();
        this.errorMessage = enabled && !token
          ? t(s, 'telegram.runtime.tokenRequired')
          : '';
        this.updateStatus('idle');
        return;
      }
      if (this.pollerActive && this.currentToken === token && this.currentAllowGroupCommands === allowGroupCommands) {
        if (this.bot) {
          try {
            await syncPrivateCommands(
              this.bot,
              allowGroupCommands,
              s,
              this.deps.getProviderCommands(),
              this.deps.getFlowCommands?.(),
              this.deps.getBuiltinCommands(),
              await this.menuOptions(),
            );
          } catch (err: unknown) {
            this.deps.onLog(`[telegram] failed to refresh localized commands: ${getErrorMessage(err)}`);
          }
        }
        if (this.status !== 'running') this.markRunning();
        return;
      }
      await this.startOrReplaceBot(token, automatic);
    }));
  }

  async shutdown(): Promise<void> {
    await this.lock.runExclusive(async () => {
      this.retry.stop();
      await this.stopInternal();
      this.updateStatus('idle');
    });
  }

  private async menuOptions(): Promise<CommandMenuOptions> {
    let accounts: MenuAccountAccess[] = [];
    try {
      accounts = (await this.deps.getMenuAccess?.()) ?? [];
    } catch (err: unknown) {
      this.deps.onLog(`[telegram] could not read per-account command access: ${getErrorMessage(err)}`);
    }
    return {
      imageToolsEnabled: this.deps.imageToolsEnabled?.() !== false,
      pairedUserIds: this.deps.getPairing().pairedUsers.map((user) => user.userId),
      accounts,
      onLog: this.deps.onLog,
    };
  }

  async refreshBotCommands(): Promise<void> {
    await this.lock.runExclusive(async () => {
      const bot = this.bot;
      if (!bot || !this.pollerActive) return;
      try {
        await syncPrivateCommands(
          bot,
          this.deps.getAllowGroupCommands(),
          this.deps.getStrings(),
          this.deps.getProviderCommands(),
          this.deps.getFlowCommands?.(),
          this.deps.getBuiltinCommands(),
          await this.menuOptions(),
        );
      } catch (err: unknown) {
        this.deps.onLog(`[telegram] failed to refresh command menu: ${getErrorMessage(err)}`);
      }
    });
  }

  async sendTaskError(
    target: TelegramReplyTarget,
    payload: { providerLabel: string; message: string },
  ): Promise<void> {
    await this.tracked(target.chatId, () => messaging.sendTaskError(this.msgCtx, target, payload));
  }

  private startRunStatus(target: TelegramReplyTarget, input: string): { status: TelegramRunStatus; end: () => void } {
    const status = createTelegramRunStatus(this.msgCtx, target);
    const end = beginBotRun(botRunKey('telegram', String(target.chatId), String(target.userId)), {
      input,
      startedAt: Date.now(),
      board: status.board,
      privateChat: target.chatId === target.userId,
    });
    return { status, end };
  }

  private async runRequest(
    { work, replyTarget }: Pick<TelegramBuiltinRequest, 'work' | 'replyTarget'>,
    input: string,
    run: (status: TelegramRunStatus) => Promise<BotBuiltinRunResult | null>,
  ): Promise<void> {
    const { status, end } = this.startRunStatus(replyTarget, input);
    const over = (): void => {
      void status.close();
      end();
    };
    work.signal.addEventListener('abort', over, { once: true });
    let result: BotBuiltinRunResult | null = null;
    try {
      result = await run(status);
    } catch (err: unknown) {
      if (isStillTold(work)) throw err;
      this.deps.onLog(`[telegram] a run already ${work.ended()} failed: ${getErrorMessage(err)}`);
      return;
    } finally {
      over();
    }
    if (!isStillTold(work, result?.ended?.changed)) {
      this.deps.onLog(`[telegram] a request of ${replyTarget.userId} was ${work.ended()} — its result is not sent`);
      return;
    }
    if (work.ended()) {
      const told = { ...replyTarget, queuedMessageId: undefined };
      if (result) await this.deliverBuiltinResult(this.msgCtx, told, result);
      return;
    }
    await this.deliverWhileWanted(work, replyTarget, result);
  }

  private async deliverWhileWanted(work: BotWork, target: TelegramReplyTarget, result: BotBuiltinRunResult | null): Promise<void> {
    let cut = false;
    const mctx = stoppableContext(this.msgCtx, work.signal, () => { cut = true; });
    try {
      if (result) await this.deliverBuiltinResult(mctx, target, result);
      else await messaging.sendTaskError(mctx, target, { providerLabel: '', message: t(this.deps.getStrings(), 'bot.builtin.notResumable') });
    } catch (err: unknown) {
      if (!cut) throw err;
    }
    if (!cut) return;
    this.deps.onLog(`[telegram] a request of ${target.userId} was ${work.ended()} — the rest of its answer is not sent`);
    if (!result?.changes || !isStillTold(work, true)) return;
    await this.answerSender(this.msgCtx).sendTaskSuccess({ ...target, queuedMessageId: undefined }, result.changes);
  }

  private async deliverBuiltinResult(mctx: TelegramMessagingContext, target: TelegramReplyTarget, result: BotBuiltinRunResult): Promise<void> {
    if (result.ok && result.videoList) {
      const before = answerBeforeList(result);
      if (before) await this.deliverBuiltinResult(mctx, target, before);
      else await messaging.clearStaleAskButtons(mctx, target);
      await messaging.sendVideoList(mctx, target, result.videoList, before !== null);
      return;
    }
    const sender = this.answerSender(mctx);
    await messaging.clearStaleAskButtons(mctx, target);
    const answered = result.ok && !result.question && !result.verbatim;
    const replyTarget = await sendLeadPhotos(sender, target, answered ? result.leadPhotos ?? [] : []);
    const waiting = (): string | null => this.deps.pendingAgentAskRunId(target.chatId, target.userId);
    const sendText = async (): Promise<void> => {
      const asked = waiting();
      if (await messaging.sendBuiltinReply(mctx, replyTarget, result)) return;
      if (waiting() === asked) this.dropAgentAsk(target.chatId, target.userId);
      await messaging.sendQuestionLost(mctx, replyTarget, result.providerLabel);
    };
    const files = answered && !result.placeCard ? result.files ?? [] : [];
    const documents = answered ? result.documents ?? [] : [];
    await sendAnswerToTelegram(sender, replyTarget, result.text, files, this.deps.getStrings(), sendText, documents);
  }

  private dropAgentAsk(chatId: number, userId: number): void {
    this.deps.onDropAgentAsk(chatId, userId);
    void clearRetiredButtons(this.bot?.api, retireAskButtons(chatId, userId), this.deps.getStrings());
  }

  private async startOrReplaceBot(token: string, automatic: boolean): Promise<void> {
    if (!automatic) {
      this.errorMessage = '';
      this.updateStatus('starting');
    }

    const { bot: candidate, intake } = this.createBot(token);
    let me: Awaited<ReturnType<typeof candidate.api.getMe>>;
    const s = this.deps.getStrings();
    try {
      me = await connectWithin(candidate.api.getMe());
    } catch (err: unknown) {
      this.wentDown(err, 'could not start');
      throw err;
    }

    try {
      await syncPrivateCommands(
        candidate,
        this.deps.getAllowGroupCommands(),
        s,
        this.deps.getProviderCommands(),
        this.deps.getFlowCommands?.(),
        this.deps.getBuiltinCommands(),
        await this.menuOptions(),
      );
    } catch (err: unknown) {
      this.deps.onLog(`[telegram] failed to sync command scope: ${getErrorMessage(err)}`);
    }

    await this.stopInternal();
    this.bot = candidate;
    this.mediaIntake = intake;
    this.currentToken = token;
    this.currentAllowGroupCommands = this.deps.getAllowGroupCommands();
    this.botUsername = me.username || '';
    this.readsAllGroupMessages = me.can_read_all_group_messages;
    this.pollerActive = true;

    candidate.start().catch((err: unknown) => {
      if (this.bot !== candidate) return;
      if (err instanceof Error && (err.name === 'AbortError' || err.message === 'The operation was aborted.')) {
        this.deps.onLog('[telegram] bot polling stopped (aborted)');
        return;
      }
      this.pollerActive = false;
      this.wentDown(err, 'bot.start failed');
    });

    this.markRunning();
    this.deps.onLog(`[telegram] bot running as @${this.botUsername || 'unknown'}`);
    void this.backfillDirectory(candidate, me.id);
  }

  private markRunning(): void {
    this.errorMessage = '';
    this.loggedFailure = '';
    this.retry.connected();
    this.updateStatus('running');
  }

  private wentDown(err: unknown, what: string): void {
    const s = this.deps.getStrings();
    const refusedKey = REFUSED_KEYS[Number((err as { error_code?: unknown } | null)?.error_code)];
    const detail = `[telegram] ${what}: ${getErrorMessage(err)}`;
    if (this.loggedFailure !== detail) this.deps.onLog(refusedKey ? detail : `${detail} — trying again`);
    this.loggedFailure = detail;
    if (refusedKey) this.retry.stop();
    else this.retry.failed();
    const message = refusedKey ? t(s, refusedKey) : t(s, 'bot.runtime.unreachable', { platform: 'Telegram' });
    const status = refusedKey ? 'error' : 'reconnecting';
    if (this.status === status && this.errorMessage === message) return;
    this.errorMessage = message;
    this.updateStatus(status);
  }

  private async backfillDirectory(bot: Bot<TelegramContext>, botId: number): Promise<void> {
    try {
      const extra = await this.deps.getDirectorySources();
      if (this.bot !== bot) return;
      const candidates = collectDirectoryCandidates({
        ...extra,
        channels: this.deps.getChannels(),
        pairedUserIds: this.deps.getPairing().pairedUsers.map((user) => user.userId),
      });
      if (candidates.chatIds.length === 0 && candidates.userIds.length === 0) return;
      await runDirectoryBackfill(
        {
          getChat: (chatId) => bot.api.getChat(chatId),
          getChatMember: (chatId, userId) => bot.api.getChatMember(chatId, userId),
        },
        botId,
        candidates,
        {
          getChannels: () => this.deps.getChannels(),
          saveChannels: (next) => this.deps.saveChannels(next),
          getPairing: () => this.deps.getPairing(),
          savePairing: (next) => this.deps.savePairing(next),
          recordContact: (input) => { void recordBotContact(input).catch(() => undefined); },
          forgetChat: (chatId) => this.forgetChannelDirectMessages(chatId),
          onLog: (message) => this.deps.onLog(message),
        },
      );
    } catch (err: unknown) {
      this.deps.onLog(`[telegram] directory backfill failed: ${getErrorMessage(err)}`);
    }
  }

  private forgetChannelDirectMessages(chatId: number): void {
    const channels = this.deps.getChannels();
    if (channels.some((item) => item.chatId === chatId)) this.deps.saveChannels(forgetChannel(channels, chatId));
    void forgetBotChat('telegram', String(chatId)).catch(() => undefined);
  }

  private groupAdminDeps(source: GroupAdminSource): GroupAdminDeps {
    return {
      listGroups: source.listGroups,
      setGrants: source.setGrants,
      isConnectorOn: source.isConnectorOn,
      readsAllGroupMessages: () => this.readsAllGroupMessages,
    };
  }

  private async offerGroupCard(bot: Bot<TelegramContext>, group: { id: string; title?: string }): Promise<void> {
    const source = this.deps.groupAdmin;
    if (!source || this.offeredGroups.has(group.id) || !this.deps.isGroupPending?.(Number(group.id))) return;
    this.offeredGroups.add(group.id);
    try {
      const sent = await offerGroupApproval(
        (chatId, view) => bot.api.sendMessage(chatId, view.text, { reply_markup: view.keyboard }),
        group,
        await source.getManagerIds(),
        {
          strings: this.deps.getStrings(),
          isConnectorOn: source.isConnectorOn,
          readsAllGroupMessages: this.readsAllGroupMessages,
          allowGroupCommands: this.deps.getAllowGroupCommands(),
        },
        this.deps.onLog,
      );
      if (sent > 0) this.deps.onLog(`[telegram] group ${group.id}'s approval card sent to ${sent} admin(s)`);
    } catch (err: unknown) {
      this.deps.onLog(`[telegram] could not send group ${group.id}'s approval card: ${getErrorMessage(err)}`);
    }
  }

  private createBot(token: string): { bot: Bot<TelegramContext>; intake: MediaIntake } {
    const bot = new Bot<TelegramContext>(token, {
      client: {
        fetch: telegramFetchCompat,
        baseFetchConfig: {},
      },
    });
    const pairingBridge = this.pairingBridge;
    attachChannelDirectMessagesFilter(bot, {
      onFirstSeen: (chatId) => this.forgetChannelDirectMessages(chatId),
      onLog: this.deps.onLog,
    });
    attachPresenceTracking(bot, {
      onPresence: ({ contact, reachability, joinedGroup }) => {
        const group = { id: contact.id, ...(contact.title ? { title: contact.title } : {}) };
        if (joinedGroup) this.deps.onGroupJoined?.(group);
        void recordBotContact(contact)
          .then(() => (
            reachability === 'ok'
              ? markBotReachable('telegram', contact.kind, contact.id)
              : markBotUnreachable('telegram', contact.kind, contact.id, reachability)
          ))
          .catch((err: unknown) => {
            this.deps.onLog(`[telegram] could not record presence: ${getErrorMessage(err)}`);
          })
          .then(() => (joinedGroup ? this.offerGroupCard(bot, group) : undefined));
      },
      onLog: this.deps.onLog,
    });
    attachChannelDiscovery(bot, {
      isPairedUser: pairingBridge.isPairedUser,
      getChannels: () => this.deps.getChannels(),
      saveChannels: (next) => this.deps.saveChannels(next),
      onLog: this.deps.onLog,
    });
    const callbacks = new TelegramCallbackRouter(this.deps.onLog);
    const intake = attachTelegramHandlers(bot, {
      groupChat: this.groupChat,
      imageToolsEnabled: this.deps.imageToolsEnabled,
      pace: this.pace,
      isPairedUser: pairingBridge.isPairedUser,
      consumePairingCode: (code, user) => {
        const result = pairingBridge.consumePairingCode(code, user);
        if (result.ok) this.afterCodePairing(bot, code, user.userId);
        return result;
      },
      ...(this.deps.accountAdmin ? { accountAdmin: this.deps.accountAdmin } : {}),
      ...(this.deps.invites
        ? { invites: { ...this.deps.invites, rememberIssuer: (code: string, managerId: number) => this.inviteIssuers.remember(code, managerId) } }
        : {}),
      allowGroupCommands: () => this.deps.getAllowGroupCommands(),
      getBotToken: () => this.deps.getToken().trim(),
      getEffectiveTargetUrl: () => this.deps.getEffectiveTargetUrl(),
      getUploadFallbackUrl: () => this.deps.getUploadFallbackUrl?.() ?? '',
      ...(this.deps.transcribe ? { transcribe: this.deps.transcribe } : {}),
      getByokContextBudgetChars: () => this.deps.getByokContextBudgetChars(),
      isAdminUser: (userId) => this.deps.isAdminUser(userId),
      ...(this.deps.canUseBuiltin ? { canUseBuiltin: this.deps.canUseBuiltin } : {}),
      ...(this.deps.canUseDownloader ? { canUseDownloader: this.deps.canUseDownloader } : {}),
      ...(this.deps.canAnalyze ? { canAnalyze: this.deps.canAnalyze } : {}),
      ...(this.deps.linkSites ? { linkSites: this.deps.linkSites } : {}),
      ...(this.deps.canChat ? { canChat: this.deps.canChat } : {}),
      ...(this.deps.isFlowAdmin ? { isFlowAdmin: this.deps.isFlowAdmin } : {}),
      ...(this.deps.isBlocked ? { isBlocked: this.deps.isBlocked } : {}),
      onPrivateChatOpened: () => this.refreshBotCommands(),
      ...(this.deps.isGroupPending ? { isGroupPending: this.deps.isGroupPending } : {}),
      ...(this.deps.groupAdmin ? { groupAdmin: this.groupAdminDeps(this.deps.groupAdmin) } : {}),
      onPendingGroupSeen: (group) => {
        const id = String(group.id);
        void recordBotContact({ platform: 'telegram', kind: 'chat', id, ...(group.title ? { title: group.title } : {}), chatType: group.type })
          .then(() => markBotReachable('telegram', 'chat', id))
          .catch(() => undefined);
      },
      ...(this.deps.onUse ? { onUse: this.deps.onUse } : {}),
      onTaskRequest: (request) => this.deps.onTaskRequest(request),
      onStatusRequest: () => this.deps.onStatusRequest(),
      onRestartApp: this.deps.onRestartApp,
      getLlmDirect: () => this.deps.getLlmDirect(),
      onLog: this.deps.onLog,
      getStrings: () => this.deps.getStrings(),
      getBotUsername: () => this.botUsername,
      getProviderCommands: this.deps.getProviderCommands,
      getBuiltinCommands: this.deps.getBuiltinCommands,
      onBuiltinCommand: (request) => this.runRequest(request, request.input, (status) => this.deps.onBuiltinCommand(
        request.key,
        request.input,
        request.targetUrl,
        request.replyTarget.chatId,
        request.replyTarget.userId,
        status.text,
        {
          ...(request.replyTo ? { replyTo: request.replyTo } : {}),
          ...(request.recentChat?.length ? { recentChat: request.recentChat } : {}),
          ...(request.chatRecap ? { chatRecap: request.chatRecap } : {}),
          ...(request.modelNamed ? { modelNamed: request.modelNamed } : {}),
          ...(request.attachments?.length ? { attachments: request.attachments } : {}),
          conversation: request.work.conversation,
          watch: status.watch,
        },
      )),
      hasPendingAgentAsk: (chatId, userId, sent) => this.deps.hasPendingAgentAsk(chatId, userId, sent),
      pendingAgentAskRunId: (chatId, userId) => this.deps.pendingAgentAskRunId(chatId, userId),
      callbacks,
      onDropAgentAsk: (chatId, userId) => this.dropAgentAsk(chatId, userId),
      onNewConversation: (chatId, userId) => this.deps.onNewConversation(chatId, userId),
      onAgentAnswer: (request) => {
        const { chatId, userId } = request.replyTarget;
        return this.runRequest(request, request.answer, async (status) => (
          this.deps.hasPendingAgentAsk(chatId, userId, request.sent)
            ? this.deps.onAgentAnswer(request.answer, chatId, userId, status.text, status.watch)
            : null
        ));
      },
      getFlowCommands: this.deps.getFlowCommands,
      onFlowCommand: this.deps.onFlowCommand,
    });

    bot.catch((err) => {
      if (this.bot !== bot) return;
      this.deps.onLog(`[telegram] middleware error: ${getErrorMessage(err)}`);
    });
    return { bot, intake };
  }

  private async stopInternal(): Promise<void> {
    this.mediaIntake?.dispose();
    this.mediaIntake = null;
    void this.groupChat.flush();
    clearFlowButtons();
    clearAskButtons();
    clearMemoryUndoButtons();
    if (!this.bot) {
      this.pollerActive = false;
      this.currentToken = '';
      this.currentAllowGroupCommands = false;
      return;
    }
    this.updateStatus('stopping');
    const current = this.bot;
    this.bot = null;
    this.pollerActive = false;
    this.currentToken = '';
    this.currentAllowGroupCommands = false;
    this.botUsername = '';
    this.readsAllGroupMessages = undefined;
    try {
      await Promise.race([
        Promise.resolve(current.stop()),
        delay(3_000),
      ]);
      this.deps.onLog('[telegram] bot stopped');
    } catch (err: unknown) {
      this.deps.onLog(`[telegram] failed to stop bot: ${getErrorMessage(err)}`);
    }
  }

  private updateStatus(next: TelegramRuntimeStatus): void {
    this.status = next;
    this.emitRuntime();
  }

  private emitRuntime(): void {
    this.deps.onRuntime(this.getSnapshot());
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
