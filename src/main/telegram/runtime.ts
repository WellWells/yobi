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
import type { MemoryNote } from '../../shared/userMemory';
import type { BotCommandAccessMode } from '../../shared/botCommandAccess';
import type { AgentAskShown, BotBuiltinRunResult, BotMessageSent } from '../botBuiltinCommands';
import { t } from '../i18n';
import { getErrorMessage } from './errors';
import * as messaging from './messaging';
import { editProactiveVideo } from './editVideo';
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
import { sendAnswerToTelegram, sendLeadPhotos } from '../chat/answerPictures';
import { createTelegramRunStatus, type TelegramRunStatus } from './runStatus';
import { beginBotRun, botRunKey } from '../botChat/activeRuns';
import { BotRetry, connectWithin } from '../botChat/botRetry';
import type { AgentRunWatch } from '../chat/agentCommand';
import type { StepProgress } from '../../shared/stepProgress';

export interface TelegramRuntimeDeps {
  getEnabled: () => boolean;
  getToken: () => string;
  getAllowGroupCommands: () => boolean;
  getLlmDirect: () => BotLlmDirectConfig;
  getPairing: () => TelegramPairingState;
  savePairing: (next: TelegramPairingState) => void;
  /** An id has just paired with a code: give it the default grants (saved with the pairing). */
  grantPairingDefaults?: (userId: number) => void;
  getChannels: () => TelegramChannel[];
  saveChannels: (next: TelegramChannel[]) => void;
  getDirectorySources: () => Promise<Omit<DirectorySources, 'channels' | 'pairedUserIds'>>;
  isAdminUser: (userId: number) => boolean;
  /** Whether an account may type a built-in command in a chat (its grants). */
  canUseBuiltin?: (key: BotBuiltinCommandKey, userId: number, chatId: number) => Promise<boolean>;
  /** Whether an account's pasted link may run the downloader in a chat (its download grant). */
  canUseDownloader?: (userId: number, chatId: number) => Promise<boolean>;
  /** Whether the analysis buttons work for an account in a chat (its analyze grant, or the group's). */
  canAnalyze?: (userId: number, chatId: number) => Promise<boolean>;
  /** Which sites' pasted links run their built-in (Settings › Recognize links). */
  linkSites?: () => LinkSiteFilter;
  /** Whether someone may talk to the bot in a chat (paired, or a group's grant). */
  canChat?: (userId: number, chatId: number) => Promise<boolean>;
  /** Whether an account may run a flow command limited to admins in a chat. */
  isFlowAdmin?: (userId: number, chatId: number) => Promise<boolean>;
  /** Blocked by the owner. */
  isBlocked?: (userId: number) => boolean;
  /** A group the owner has not allowed yet: the bot ignores everything in it. */
  isGroupPending?: (chatId: number) => boolean;
  /** The bot was just added to a group (not a channel). */
  onGroupJoined?: (group: { id: string; title?: string }) => void;
  /** `/groups`, and a joined group's card sent to the admins. Absent = groups are managed in settings only. */
  groupAdmin?: GroupAdminSource;
  /** `/users`, pairing requests and their cards. Absent = accounts are managed in settings only. */
  accountAdmin?: AccountAdminDeps;
  /** `/invite`: the settings page's pairing-code store. */
  invites?: Omit<InviteDeps, 'rememberIssuer'>;
  /** An unpaired person addressed the bot in a chat. */
  onUse?: (user: PairingUserProfile, chatId: number) => void;
  /** Per paired account, what its own private-chat "/" menu should add to the shared one. */
  getMenuAccess?: () => Promise<MenuAccountAccess[]>;
  onTaskRequest: (request: TelegramTaskRequest) => Promise<{ taskId: string }>;
  onStatusRequest: () => string;
  onRestartApp?: () => void;
  onLog: (message: string) => void;
  onRuntime: (snapshot: TelegramRuntimeSnapshot) => void;
  getStrings: () => Record<string, string>;
  getProviderCommands: () => ResolvedProviderCommand[];
  getBuiltinCommands: () => ResolvedBuiltinCommand[];
  onBuiltinCommand: (
    key: BotRunKind,
    input: string,
    targetUrl: string,
    chatId: number,
    userId: number,
    onProgressText: (text: string) => void,
    chat?: Pick<TelegramBuiltinRequest, 'replyTo' | 'recentChat' | 'chatRecap' | 'modelNamed' | 'attachments'> & { watch?: AgentRunWatch },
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
  /** The question went out: its message, and whether its choices were numbered (buttons are not). */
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
    pressedVideo?: boolean,
  ) => Promise<{ taskId: string; result: Promise<FlowExecutionResult> }>;
  getEffectiveTargetUrl: () => string;
  getUploadFallbackUrl?: () => string;
  getByokContextBudgetChars: () => number;
}

/** What Telegram answers when no retry helps: a token it does not know, or a second poller. */
const REFUSED_KEYS: Readonly<Record<number, string>> = {
  401: 'telegram.runtime.tokenRejected',
  404: 'telegram.runtime.tokenRejected',
  409: 'telegram.runtime.conflict',
};

export class TelegramRuntime {
  private bot: Bot<TelegramContext> | null = null;
  private status: TelegramRuntimeStatus = 'idle';
  private botUsername = '';
  /** What was said lately in each group: a request's context, and what `telegram_read` summarises. */
  private readonly groupChat = sharedGroupChatLog();
  /** How often each person may start work; kept across restarts of the bot, so a restart is no reset. */
  private readonly pace = createBotRequestPace();
  private readsAllGroupMessages: boolean | undefined;
  /** Groups whose approval card the admins already got this run. */
  private readonly offeredGroups = new Set<string>();
  /** Who issued each pairing code sent from Telegram (`/invite`). */
  private readonly inviteIssuers = new InviteIssuers();
  private readonly pairingBridge: PairingBridge;
  private errorMessage = '';
  private currentToken = '';
  private currentAllowGroupCommands = false;
  private pollerActive = false;
  /** The failure last logged: the same one is not logged again on every retry. */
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
      // The platform's WebP decoder, loaded on first use: it pulls in Electron.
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
        // Its private "/" menu lists what its grants allow, the defaults it was just given too.
        void this.refreshBotCommands();
      },
      (userId) => this.deps.grantPairingDefaults?.(userId),
    );
    this.emitRuntime();
  }

  /**
   * A manager let this person in without a code (`/users`, a request card, the settings page):
   * paired with every effect a code pairing has, then told so in their private chat when the bot
   * is running. Idempotent: an id already paired changes nothing and is not messaged again.
   */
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

  /** A code was used: when a manager issued it from Telegram, they get the new account's card. */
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

  async sendProactive(chatId: number, text: string, extras?: BotSendExtras): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => messaging.sendProactive(this.msgCtx, chatId, text, extras));
  }

  async sendProactiveFile(
    chatId: number,
    filePath: string,
    sendAs: TelegramSendAs,
    caption?: string,
    authorizedPaths?: string[],
    extras?: BotSendExtras,
  ): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => messaging.sendProactiveFile(
      this.msgCtx, chatId, filePath, sendAs, caption, authorizedPaths, extras,
    ));
  }

  /** The bot's own video message `messageId` takes this MP4, caption and buttons (`editVideo.ts`). */
  async editProactiveVideo(chatId: number, messageId: number, filePath: string, caption?: string, authorizedPaths?: string[], extras?: BotSendExtras): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => editProactiveVideo(this.msgCtx, chatId, messageId, filePath, caption, authorizedPaths, extras));
  }

  async sendProactiveAlbum(chatId: number, filePaths: string[], caption?: string, authorizedPaths?: string[], replyTo?: number): Promise<void> {
    await this.retry.ready();
    await this.tracked(chatId, () => messaging.sendProactiveAlbum(this.msgCtx, chatId, filePaths, caption, authorizedPaths, replyTo));
  }

  /**
   * Deletes one message: true when it went. Telegram lets a bot delete what others send only in a
   * private chat, or in a group where it may delete messages; anything else is refused, as is a
   * message over 48 hours old.
   */
  /** The running bot as what making a sticker set needs, read now: a restarted bot is the new one. */
  stickerApi(): TelegramStickerApi {
    return stickerApiOf(this.bot?.api ?? null, this.botUsername, telegramOwnerId);
  }

  async deleteMessage(chatId: number, messageId: number): Promise<boolean> {
    const api = this.bot?.api;
    if (!api) return false;
    return api.deleteMessage(chatId, messageId).then(() => true, () => false);
  }

  async sendPictureReply(target: TelegramReplyTarget, files: readonly string[], caption: string): Promise<boolean> {
    return this.tracked(target.chatId, () => messaging.sendPictureReply(this.msgCtx, target, files, caption));
  }

  async sendDocumentReply(target: TelegramReplyTarget, file: string, caption: string): Promise<boolean> {
    return this.tracked(target.chatId, () => messaging.sendDocumentReply(this.msgCtx, target, file, caption));
  }

  /**
   * A negative id is a group or channel, a positive one a user — the directory keeps them apart so
   * "blocked" is never reported against a channel, nor "kicked" against a person.
   */
  private async tracked<T>(chatId: number, send: () => Promise<T>): Promise<T> {
    const kind: BotContactKind = chatId < 0 ? 'chat' : 'user';
    return trackBotSend('telegram', kind, String(chatId), send);
  }

  async syncWithConfig(): Promise<void> {
    await this.sync(false);
  }

  /** Connects again now with the same settings (the settings page's button). */
  async reconnect(): Promise<void> {
    this.currentToken = '';
    this.retry.stop();
    await this.sync(false);
  }

  /** `automatic` = a retry on its own: the status stays "reconnecting" until it changes. */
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
        // A replacement that could not connect is no longer wanted: the running bot is the right one.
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
      // Fails closed: without the grants every chat gets the shared menu only.
      this.deps.onLog(`[telegram] could not read per-account command access: ${getErrorMessage(err)}`);
    }
    return {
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

  async sendTaskSuccess(target: TelegramReplyTarget, response: string, memoryNotes?: readonly MemoryNote[]): Promise<void> {
    await this.tracked(target.chatId, () => messaging.sendTaskSuccess(this.msgCtx, target, response, memoryNotes));
  }

  async sendTaskError(
    target: TelegramReplyTarget,
    payload: { providerLabel: string; message: string },
  ): Promise<void> {
    await this.tracked(target.chatId, () => messaging.sendTaskError(this.msgCtx, target, payload));
  }

  /**
   * The run's status message and its entry among the runs going (`botChat/activeRuns.ts`), so a
   * message the same person sends meanwhile is told it is still working. `end` drops the entry.
   */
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

  private async deliverBuiltinResult(target: TelegramReplyTarget, result: BotBuiltinRunResult): Promise<void> {
    // A picture reply sends no text: the buttons of the question the request dropped come off here.
    await messaging.clearStaleAskButtons(this.msgCtx, target);
    const answered = result.ok && !result.question && !result.verbatim;
    // A Maps place's photos go first, in a message of their own; the answer follows.
    const replyTarget = await sendLeadPhotos(this, target, answered ? result.leadPhotos ?? [] : []);
    const sendText = async (): Promise<void> => {
      const shown = await messaging.sendBuiltinReply(this.msgCtx, replyTarget, result);
      // A question the user never saw whole cannot be answered: no "1" may approve it.
      if (!shown) this.dropAgentAsk(target.chatId, target.userId);
    };
    // A drawn picture or a made file is the reply itself, its words the caption (`sendAnswerToTelegram`).
    const files = answered ? result.files ?? [] : [];
    const documents = answered ? result.documents ?? [] : [];
    await sendAnswerToTelegram(this, replyTarget, result.text, files, this.deps.getStrings(), sendText, documents);
  }

  /** The question stops waiting, and its buttons come off with it (best effort, not awaited). */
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
      // The boot call does not wait for this: without the line the log never says the bot is down.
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

  /**
   * The bot could not connect, or its polling ended. Telegram refusing the token, or another
   * program polling the same bot, stops it until the settings change or the user reconnects;
   * anything else (no network, Telegram down) is tried again on its own.
   */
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

  /**
   * Fire-and-forget: my_chat_member only fires when the bot's own status changes, so a chat it was
   * already sitting in can never re-announce itself. Asking Telegram about the ids we still hold is
   * the only way back from a cleared config.
   */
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

  /**
   * A channel's direct-messages chat recorded before it could be told from a group leaves the
   * group list and the recipients: nobody can approve it, and a plain send to it fails.
   */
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

  /**
   * The bot was just added to a group still waiting for approval: each admin gets its card in
   * their private chat, once per group per run (a re-sent join does not send it again).
   */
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
          // After the group is on the list, so "Allow" on the card finds it.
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
    // One router per bot; the handlers register their own kinds of button on it.
    const callbacks = new TelegramCallbackRouter(this.deps.onLog);
    const intake = attachTelegramHandlers(bot, {
      groupChat: this.groupChat,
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
      getByokContextBudgetChars: () => this.deps.getByokContextBudgetChars(),
      isAdminUser: (userId) => this.deps.isAdminUser(userId),
      ...(this.deps.canUseBuiltin ? { canUseBuiltin: this.deps.canUseBuiltin } : {}),
      ...(this.deps.canUseDownloader ? { canUseDownloader: this.deps.canUseDownloader } : {}),
      ...(this.deps.canAnalyze ? { canAnalyze: this.deps.canAnalyze } : {}),
      ...(this.deps.linkSites ? { linkSites: this.deps.linkSites } : {}),
      ...(this.deps.canChat ? { canChat: this.deps.canChat } : {}),
      ...(this.deps.isFlowAdmin ? { isFlowAdmin: this.deps.isFlowAdmin } : {}),
      ...(this.deps.isBlocked ? { isBlocked: this.deps.isBlocked } : {}),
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
      onBuiltinCommand: async (request) => {
        const { status, end } = this.startRunStatus(request.replyTarget, request.input);
        let result: BotBuiltinRunResult;
        try {
          result = await this.deps.onBuiltinCommand(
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
              watch: status.watch,
            },
          );
        } finally {
          // Not awaited: the answer deletes the acknowledgement, so an edit still in flight
          // can only fail quietly, and a hung edit must not hold the answer back.
          void status.close();
          end();
        }
        await this.deliverBuiltinResult(request.replyTarget, result);
      },
      hasPendingAgentAsk: (chatId, userId, sent) => this.deps.hasPendingAgentAsk(chatId, userId, sent),
      pendingAgentAskRunId: (chatId, userId) => this.deps.pendingAgentAskRunId(chatId, userId),
      callbacks,
      onDropAgentAsk: (chatId, userId) => this.dropAgentAsk(chatId, userId),
      onNewConversation: (chatId, userId) => this.deps.onNewConversation(chatId, userId),
      onAgentAnswer: async (request) => {
        const { status, end } = this.startRunStatus(request.replyTarget, request.answer);
        let result: BotBuiltinRunResult | null;
        try {
          result = await this.deps.onAgentAnswer(
            request.answer,
            request.replyTarget.chatId,
            request.replyTarget.userId,
            status.text,
            status.watch,
          );
        } finally {
          void status.close();
          end();
        }
        if (!result) {
          await messaging.sendTaskError(this.msgCtx, request.replyTarget, {
            providerLabel: '',
            message: t(this.deps.getStrings(), 'bot.builtin.notResumable'),
          });
          return;
        }
        await this.deliverBuiltinResult(request.replyTarget, result);
      },
      getFlowCommands: this.deps.getFlowCommands,
      onFlowCommand: this.deps.onFlowCommand,
    });

    // One update's handler failing leaves polling running (grammY moves on to the next update), so it
    // is logged, not reported as the bot being down.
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
    // A menu sent under the old token must not start a run on a bot that has been stopped or swapped.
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
