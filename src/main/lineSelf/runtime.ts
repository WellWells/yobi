import type { LineSelfTargetOption, SocketBotAccountInfo } from '../../shared/types';
import { t } from '../i18n';
import { LineError } from '../line/errors';
import { FlowUserError } from '../flow/userError';
import type { FlowBotMessage } from '../flow/types';
import { SocketBotRuntime, type SocketBotOutgoing, type SocketBotRuntimeDeps } from '../botChat/socketRuntime';
import { singleLinkOf } from '../../shared/linkQuestion';
import { targetMessage } from '../line/lineSendReply';
import type { BotAgentContext, BotAgentMedia, BotChatEvent, BotChatOutput, BotChatRouterDeps, BotPairingProfileInput } from '../botChat/types';
import type { SendFilesRequest, SendRequest } from '../line/lineService';
import type { DownloadResult } from '../line/lineMediaRows';
import type { MessageDownloadRequest } from '../line/lineMessageDownload';
import type { SendFilesPlan } from '../line/lineSendFiles';
import type { SendPlan } from '../line/lineSendText';
import { parseBotCommand } from '../botChat/commands';
import { isBotImageRequest, type ImageSource } from '../botChat/imageCommands';
import { acceptsImage } from '../botChat/imageAttachments';
import { botMediaTempDir } from '../botChat/mediaTemp';
import { chatMessagesAfter, markBefore, watchedMessagesAfter, type MessageMark, type WatchedMessage } from '../line/ownMessages';
import { MAX_LIMIT } from '../line/schema';
import { lineSendsSettled, sentThroughLine } from '../line/sentMessages';
import type { LineReader } from '../line/reader';
import { createLineSelfAdmin, LINE_SELF_OWNER_ONLY_COMMANDS, type LineSelfAdmin, type LineSelfAdminSource } from './admin';
import { lineSelfChatContext } from './chatContext';
import { fetchRow, defaultMediaPrompt, lineSelfMediaUnavailable, pinSavedCopy, prepareLineSelfMedia } from './media';
import { requestMedia, type LineSelfMediaRef } from './mediaRows';
import { BotConnectError, type BotRetryTiming } from '../botChat/botRetry';
import { isLineDirectChat, isLineGroupChat } from './chats';
import { inOwnGroup, LineSelfDelivery, type TypedLine } from './delivery';
import { lineSelfRunStatus } from './runStatus';
import { createLineSelfSender, type LineSelfSenderDeps } from './sender';
import { addressedText, groupRequest, isYobiReply } from './text';
import { LineSelfWatcher, START_GRACE_MS, type LineSelfStore, type LineSelfWatcherDeps } from './watcher';
import { lineSelfChatKey, parseLineSelfChatKey, PC_ACCOUNT } from './accountKeys';
import { answeringOrder, GroupOwners, lendFrom, pcOnly, sendsOf, type LineSelfAccountLink, type LineSelfAccounts, type LineSelfAccountSource } from './accountWatchers';

async function within(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]);
  clearTimeout(timer);
}

export interface LineSelfTextEvent extends BotChatEvent {
  lineChatId: string;
  row: number;
  messageId: string;
  replyToId?: string;
  fromQuotedLink?: true;
  media?: LineSelfMediaRef;
  mediaOnly?: true;
}

export interface LineSelfService {
  getReader: (options?: { scan?: boolean }) => Promise<LineReader>;
  openFresh: LineSelfStore['openFresh'];
  databasePath: () => string | null;
  send: (req: SendRequest) => Promise<SendPlan>;
  sendFiles: (req: SendFilesRequest) => Promise<SendFilesPlan>;
  downloadMessage?: (req: MessageDownloadRequest) => Promise<DownloadResult>;
  endCall?: () => void;
}

export interface LineSelfRuntimeDeps extends SocketBotRuntimeDeps<LineSelfTextEvent> {
  readerEnabled: () => boolean;
  service: () => Promise<LineSelfService>;
  scanTokens: () => Promise<string[]>;
  coreProblem: () => Promise<string>;
  accounts?: () => Promise<LineSelfAccounts>;
  followEnded?: (listener: (accountId: string) => void) => () => void;
  freshLogin?: (accountId: string) => Promise<void>;
  loginEnded?: (name: string) => void;
  ensureOwner: (owner: { userId: string; displayName?: string }) => Promise<void>;
  knownChats: () => Promise<readonly string[]>;
  liveChat?: (chatId: string) => Promise<LineSelfTargetOption | null>;
  pictureFile?: (url: string) => Promise<string>;
  photoFile?: (file: string) => Promise<string>;
  uploadFallbackUrl?: () => string;
  transcribe?: (file: string, signal?: AbortSignal) => Promise<string>;
  appModelUrl?: () => string;
  mediaDir?: string;
  admin?: LineSelfAdminSource;
  platformSupported?: () => boolean;
  watcher?: Partial<Pick<LineSelfWatcherDeps, 'statMs' | 'now' | 'intervalMs'>>;
  sender?: Partial<Pick<LineSelfSenderDeps, 'gapMs' | 'sleep' | 'now'>>;
}

const AUDIENCE_TTL_MS = 60_000;
const LAST_SEND_WAIT_MS = 10_000;
const READ_BACK_ROWS = 200;
const TAKEN_IDS_KEPT = 2_000;

function noAccountKey(none: LineSelfAccounts['none']): string {
  if (none === 'botOff') return 'bot.lineSelf.noAccount.botOff';
  if (none === 'pcOff') return 'bot.lineSelf.noAccount.pcOff';
  return 'bot.lineSelf.noAccount';
}

export class LineSelfRuntime extends SocketBotRuntime<LineSelfTextEvent> {
  private readonly links = new Map<string, LineSelfAccountLink>();
  private scope = 'all';
  private stopHearingEnds: (() => void) | null = null;
  private readonly taken = new Set<string>();
  private readonly groupOwners = new GroupOwners({
    order: () => answeringOrder([...this.links.keys()], this.scope),
    inGroup: (account, chatId) => this.inGroup(account, chatId),
  });
  private readonly audience = new Map<string, { solo: boolean; at: number }>();
  private readonly askedIn = new Map<string, string>();
  private readonly directChats = new Set<string>();
  private homeChat = '';
  private readonly homes = new Set<string>();
  private readonly delivery: LineSelfDelivery;
  private lastSends: Promise<unknown> = Promise.resolve();
  private readonly leftOff = new Map<string, { ownMid: string; mark: MessageMark; at: number }>();
  private allOpen: Promise<void> = Promise.resolve();
  private readonly adminMenus: LineSelfAdmin;

  constructor(private readonly selfDeps: LineSelfRuntimeDeps) {
    super('lineSelf', { ...selfDeps, groupPairingRequests: true, groupCommands: true });
    this.delivery = new LineSelfDelivery({
      where: (key) => this.where(key),
      hasPendingAgentAsk: selfDeps.hasPendingAgentAsk,
      pictureFile: selfDeps.pictureFile,
      getStrings: selfDeps.getStrings,
      onLog: selfDeps.onLog,
    });
    const asked = (event: BotChatEvent): LineSelfTextEvent => event as LineSelfTextEvent;
    this.adminMenus = createLineSelfAdmin({
      source: () => selfDeps.admin,
      ownMid: () => this.primary()?.ownMid ?? '',
      isOwner: (mid) => this.isOwnMid(mid),
      isFlowAdmin: (chatId, userId) => selfDeps.isFlowAdmin?.(chatId, userId) ?? Promise.resolve(false),
      getStrings: selfDeps.getStrings,
      send: (event, message) => this.delivery.sendToTarget(asked(event).lineChatId, {
        text: message.text,
        buttons: message.buttons,
        ...(asked(event).messageId ? { replyTo: asked(event).messageId } : {}),
      }),
      reply: (event, text) => this.delivery.post(asked(event).lineChatId, text, { replyTo: asked(event).messageId }),
      onLog: selfDeps.onLog,
    });
  }

  protected ownerCommands(): BotChatRouterDeps<LineSelfTextEvent>['ownerCommands'] {
    if (!(this.deps as LineSelfRuntimeDeps).admin) return undefined;
    return {
      users: (event) => this.adminMenus.users(event),
      groups: (event) => this.adminMenus.groups(event),
    };
  }

  protected onPairingRequestTold(user: BotPairingProfileInput, group?: { title: string }): void {
    if (!this.selfDeps.admin) return;
    void (async () => {
      const target = await this.privateChat(await this.selfDeps.knownChats());
      if (!target) {
        this.deps.onLog(`[lineSelf] no one-person group to post ${user.userId}'s request in`);
        return;
      }
      const notice = (numbered: boolean): SocketBotOutgoing => this.adminMenus.requestNotice(user, group, numbered);
      await this.delivery.sendToTarget(target, notice(true), { unlessMenuOpen: notice(false) });
    })().catch((err: unknown) => this.deps.onLog(`[lineSelf] could not post ${user.userId}'s request: ${err instanceof Error ? err.message : String(err)}`));
  }

  protected output(): BotChatOutput<LineSelfTextEvent> {
    return {
      reply: (event, text, signal) => this.delivery.post(event.lineChatId, text, { replyTo: event.messageId, signal }),
      push: (event, text, signal) => this.delivery.post(event.lineChatId, text, { replyTo: event.messageId, signal }),
      quietStart: true,
      belowQuestion: (event) => this.delivery.belowQuestion(event),
      pairingCodes: false,
      listsOwnerCommand: (name, userId) => !LINE_SELF_OWNER_ONLY_COMMANDS.has(name) || this.isOwnMid(userId),
      pushResult: (event, result, signal) => this.delivery.pushResult(event, result, signal),
      displayName: (event) => this.nameOf(event.userId, event.lineChatId),
      groupName: (chatId) => this.chatName(chatId),
      replyRef: (event) => event.messageId,
      sendImage: (event, message) => this.delivery.sendImage(event, message),
      agentContext: (event, input) => this.agentContext(event, input),
      agentMedia: (event, targetUrl, signal) => this.agentMedia(event, targetUrl, signal),
      runStatus: (event, board) => lineSelfRunStatus(board, {
        solo: inOwnGroup(event),
        send: (text) => this.delivery.post(event.lineChatId, text),
        getStrings: this.deps.getStrings,
      }),
    };
  }

  private awaitsAnswer(line: TypedLine & Pick<LineSelfTextEvent, 'chatId' | 'lineChatId'>): boolean {
    return this.selfDeps.hasPendingAgentAsk(line.chatId, line.userId) && this.delivery.belowQuestion(line);
  }

  private async agentMedia(event: LineSelfTextEvent, targetUrl: string, signal: AbortSignal): Promise<BotAgentMedia | null> {
    if (!event.media || !this.deps.isPairedUser(event.userId)) return null;
    const aboutMedia = event.media.quoted || event.mediaOnly === true;
    let media: BotAgentMedia;
    try {
      media = await this.prepareMedia(event.media, event, targetUrl, signal);
    } catch (err: unknown) {
      this.deps.onLog(`[lineSelf] could not prepare the media of message ${event.messageId}: ${err instanceof Error ? err.message : String(err)}`);
      return aboutMedia ? lineSelfMediaUnavailable(targetUrl, this.deps.getStrings()) : null;
    }
    if (!media.refusal || aboutMedia) return media;
    this.deps.onLog(`[lineSelf] the file before message ${event.messageId} cannot be read — answering its words alone`);
    return null;
  }

  private async prepareMedia(ref: LineSelfMediaRef, event: LineSelfTextEvent, targetUrl: string, signal: AbortSignal): Promise<BotAgentMedia> {
    const { link, chatId } = this.running(event.lineChatId);
    const service = await link.service();
    const download = service.downloadMessage?.bind(service);
    const effective = targetUrl || (this.selfDeps.appModelUrl?.() ?? '');
    const media = await prepareLineSelfMedia(ref, { chatId, userId: event.userId, targetUrl: effective, asked: event.text }, {
      ...(download ? { download } : {}),
      tokens: () => link.sender.tokens(),
      fallbackUrl: this.selfDeps.uploadFallbackUrl?.() ?? '',
      ...(this.selfDeps.transcribe ? { transcribe: this.selfDeps.transcribe } : {}),
      strings: this.deps.getStrings(),
      onLog: this.deps.onLog,
      ...(this.selfDeps.mediaDir ? { dir: this.selfDeps.mediaDir } : {}),
    }, signal);
    return media.targetUrl === effective ? { ...media, targetUrl } : media;
  }

  private async requestMediaOf(chatId: string, speaker: string, request: { id: string; text: string; row: number; createdMs: number; replyTo?: string; explicitImage?: boolean }): Promise<LineSelfMediaRef | null> {
    const at = this.where(chatId);
    if (!at || !this.deps.isPairedUser(speaker)) return null;
    const line = { messageId: request.id, userId: speaker, lineChatId: chatId, text: request.text, row: request.row, ...(request.replyTo ? { replyToId: request.replyTo } : {}) };
    const answers = [chatId, at.link.ownMid].some((asked) => this.awaitsAnswer({ ...line, chatId: asked }));
    if (!request.explicitImage && answers) return null;
    try {
      const { reader, close } = await (await at.link.service()).openFresh();
      try {
        return requestMedia(reader, {
          chatId: at.chatId,
          userId: speaker,
          messageId: request.id,
          sentAt: request.createdMs,
          ...(request.replyTo ? { replyToId: request.replyTo } : {}),
          sentByBot: (messageId) => this.sentByYobi(messageId),
        });
      } finally {
        close();
      }
    } catch (err: unknown) {
      this.deps.onLog(`[lineSelf] could not read what message ${request.id} is about: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  private async agentContext(event: LineSelfTextEvent, input: string): Promise<BotAgentContext> {
    const { link, chatId } = this.running(event.lineChatId);
    const { reader, close } = await (await link.service()).openFresh();
    try {
      const ownGroup = inOwnGroup(event);
      return lineSelfChatContext(reader, {
        lineChatId: chatId,
        userId: event.userId,
        sentAt: event.sentAt ?? Date.now(),
        ...(event.replyToId ? { replyToId: event.replyToId } : {}),
        ...(event.fromQuotedLink ? { fromQuotedLink: true } : {}),
        privateChat: ownGroup,
        sharedGroup: isLineGroupChat(chatId) && !ownGroup,
        ownName: link.ownName,
      }, input);
    } finally {
      close();
    }
  }

  protected retryTiming(): BotRetryTiming {
    return { firstDelayMs: 60_000, maxDelayMs: 300_000, cooldownMs: 60_000 };
  }

  protected async connect(_secrets: Record<string, string>, automatic: boolean): Promise<SocketBotAccountInfo> {
    let opened: () => void = () => undefined;
    this.allOpen = new Promise((resolve) => { opened = resolve; });
    try {
      return await this.openAccounts(automatic);
    } finally {
      opened();
    }
  }

  private async openAccounts(automatic: boolean): Promise<SocketBotAccountInfo> {
    const s = this.deps.getStrings();
    const supported = (this.selfDeps.platformSupported ?? (() => process.platform === 'win32'))();
    if (!supported && (!this.selfDeps.accounts || await this.selfDeps.coreProblem())) throw new BotConnectError(t(s, 'bot.lineSelf.windowsOnly'), { fatal: true });
    if (!this.selfDeps.readerEnabled()) throw new BotConnectError(t(s, 'bot.lineSelf.readerOff'), { fatal: true });
    if (await this.selfDeps.coreProblem()) throw new BotConnectError(t(s, 'bot.lineSelf.coreMissing'), { fatal: true });
    const wanted = this.selfDeps.accounts ? await this.selfDeps.accounts() : pcOnly(this.selfDeps.service, this.selfDeps.scanTokens);
    const list = wanted.list.filter((a) => supported || a.id !== PC_ACCOUNT);
    if (!wanted.partial) for (const id of this.leftOff.keys()) if (!list.some((a) => a.id === id)) this.leftOff.delete(id);
    if (list.length === 0) throw new BotConnectError(t(s, supported ? noAccountKey(wanted.none) : 'bot.lineSelf.windowsOnly'), { fatal: true });
    this.scope = wanted.scope;
    if (this.delivery.sending()) await within(this.lastSends, LAST_SEND_WAIT_MS);
    for (const source of list) {
      try {
        this.links.set(source.id, await this.startAccount(source, automatic));
      } catch (err: unknown) {
        if (!automatic || list.length > 1) this.deps.onLog(`[lineSelf] could not open the LINE database of ${source.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const first = this.primary();
    if (!first) throw new BotConnectError(t(s, list.some((a) => a.id === PC_ACCOUNT) ? 'bot.lineSelf.cannotRead' : 'bot.lineSelf.cannotRead.accounts'));
    this.stopHearingEnds = this.selfDeps.followEnded?.((accountId) => this.loginEnded(accountId)) ?? null;
    for (const link of this.links.values()) {
      await this.readBackSent(link).catch((err: unknown) => this.deps.onLog(`[lineSelf] could not read back what was sent before connecting anew: ${err instanceof Error ? err.message : String(err)}`));
    }
    return { id: first.ownMid, name: first.ownName || 'LINE' };
  }

  private async startAccount(source: LineSelfAccountSource, automatic: boolean): Promise<LineSelfAccountLink> {
    const lend = lendFrom(source.id, source.service);
    const { ownMid, ownName } = await lend(async (service) => {
      const reader = await service.getReader({ scan: !automatic });
      const mid = reader.myMid();
      const name = reader.displayNameOf(mid);
      return { ownMid: mid, ownName: name === mid ? '' : name };
    });
    await this.selfDeps.ensureOwner({ userId: ownMid, ...(ownName ? { displayName: ownName } : {}) }).catch((err: unknown) => {
      this.deps.onLog(`[lineSelf] could not pair the account as yours: ${err instanceof Error ? err.message : String(err)}`);
    });
    const sender = createLineSelfSender({
      ...sendsOf(source, lend),
      scanTokens: source.scanTokens,
      ...(this.selfDeps.photoFile ? { photoFile: this.selfDeps.photoFile } : {}),
      onLog: this.deps.onLog,
      ...this.selfDeps.sender,
    });
    const watcher: LineSelfWatcher = new LineSelfWatcher({
      store: {
        openFresh: async () => {
          if (!this.selfDeps.readerEnabled()) throw new Error('the LINE connector is off');
          return (await source.service()).openFresh();
        },
        databasePath: async () => (await source.service()).databasePath(),
      },
      ownMid,
      query: (reader, mark, limit) => {
        const waitingForImages = this.router.images.waitingScopes().flatMap((key) => {
          const [chat, speaker] = JSON.parse(key) as string[];
          if (!this.deps.isPairedUser(speaker) || !isLineDirectChat(speaker)) return [];
          return lineSelfChatKey(source.id, speaker) === chat ? [speaker] : [];
        });
        return watchedMessagesAfter(reader.access(), mark, { ownIds: new Set([ownMid]), limit, waitingForImages });
      },
      onMessages: (rows) => this.onRows(source.id, watcher, rows),
      onLog: this.deps.onLog,
      ...this.selfDeps.watcher,
    });
    const left = this.leftOff.get(source.id);
    await watcher.start(left?.ownMid === ownMid && Date.now() - left.at < START_GRACE_MS ? left.mark : undefined);
    this.leftOff.delete(source.id);
    return { ...source, ownMid, ownName, sender, watcher, lend };
  }

  private loginEnded(accountId: string): void {
    const link = this.links.get(accountId);
    if (!link || accountId === PC_ACCOUNT) return;
    link.watcher.stop();
    void link.sender.stop();
    this.links.delete(accountId);
    this.groupOwners.clear();
    this.deps.onLog(`[lineSelf] LINE ended the sign-in of ${link.name}; the Bot no longer answers there until it is signed in again`);
    this.selfDeps.loginEnded?.(link.name);
  }

  protected async disconnect(): Promise<void> {
    this.stopHearingEnds?.();
    this.stopHearingEnds = null;
    if (this.links.size > 0) this.lastSends = Promise.all([...this.links.values()].map((link) => link.sender.stop()));
    for (const { id, ownMid, watcher } of this.links.values()) {
      watcher.stop();
      this.leftOff.set(id, { ownMid, mark: watcher.position(), at: Date.now() });
    }
    this.links.clear();
    this.groupOwners.clear();
    this.audience.clear();
    this.homes.clear();
    if (this.deps.getEnabled() && this.selfDeps.readerEnabled()) return;
    this.leftOff.clear();
    this.taken.clear();
    this.delivery.turnedOff();
  }

  async poll(): Promise<void> {
    for (const link of [...this.links.values()]) await link.watcher.tick(true);
  }

  private primary(): LineSelfAccountLink | undefined {
    return this.links.values().next().value;
  }

  private ownLink(mid: string): LineSelfAccountLink | undefined {
    for (const link of this.links.values()) if (link.ownMid === mid) return link;
    return undefined;
  }

  private isOwnMid(mid: string): boolean {
    return this.ownLink(mid) !== undefined;
  }

  private where(key: string): { link: LineSelfAccountLink; chatId: string } | undefined {
    const { account, chatId } = parseLineSelfChatKey(key);
    const link = this.links.get(account);
    return link ? { link, chatId } : undefined;
  }

  private running(key: string): { link: LineSelfAccountLink; chatId: string } {
    const at = this.where(key);
    if (!at) throw new Error('LINE PC bot is not running in that account');
    return at;
  }

  private async inGroup(account: string, chatId: string): Promise<boolean> {
    const link = this.links.get(account);
    if (!link) return false;
    const { reader, close } = await (await link.service()).openFresh();
    try {
      const { members, note } = reader.members(chatId, MAX_LIMIT);
      if (note) throw new Error(note);
      return members.some((member) => member.is_me === true && !member.invited);
    } catch (err: unknown) {
      if (err instanceof LineError && err.code === 'CHAT_NOT_FOUND') return false;
      throw err;
    } finally {
      close();
    }
  }

  private async onRows(accountId: string, watcher: LineSelfWatcher, rows: WatchedMessage[]): Promise<void> {
    await this.allOpen;
    for (const row of rows) {
      const link = this.links.get(accountId);
      if (link?.watcher !== watcher) return;
      try {
        await this.onRow(link, row);
      } catch (err: unknown) {
        this.logFailed(row.message.id ?? '', err);
      }
    }
  }

  private readBack(link: LineSelfAccountLink, { rowId, chatId: own, createdMs, message }: WatchedMessage): void {
    const writer = message.from_me === true ? link : isLineGroupChat(own) ? this.ownLink(message.sender_id ?? '') : undefined;
    if (!writer) return;
    const text = message.type === 'unsent' ? '' : message.content ?? '';
    this.delivery.shown(lineSelfChatKey(writer.id, own), { id: message.id ?? '', text, row: rowId || createdMs }, lineSelfChatKey(link.id, own));
  }

  private async readBackSent(link: LineSelfAccountLink): Promise<void> {
    const sent = this.delivery.unread(link.id);
    if (sent.length === 0) return;
    const { reader, close } = await (await link.service()).openFresh();
    try {
      const access = reader.access();
      for (const chatId of new Set(sent.map((one) => one.chatId))) {
        const marks = sent.flatMap((one) => (one.chatId === chatId ? markBefore(access, one.id) ?? [] : []));
        const [first] = marks.sort((a, b) => a.rowId - b.rowId || a.createdMs - b.createdMs);
        if (first) for (const row of chatMessagesAfter(access, first, { chatIds: [chatId], limit: READ_BACK_ROWS })) this.readBack(link, row);
      }
    } finally {
      close();
    }
  }

  private async onRow(link: LineSelfAccountLink, stored: WatchedMessage): Promise<void> {
    const { rowId, chatId: own, createdMs, message, mentions } = stored;
    const text = message.content ?? '';
    const id = message.id ?? '';
    const row = rowId || createdMs;
    const fromMe = message.from_me === true;
    const speaker = fromMe ? link.ownMid : message.sender_id ?? '';
    const chatId = lineSelfChatKey(link.id, own);
    const group = isLineGroupChat(own);
    this.readBack(link, stored);
    if (fromMe && id && !isYobiReply(text) && !this.sentByYobi(id)) await lineSendsSettled();
    if (!id || !speaker || isYobiReply(text) || this.sentByYobi(id) || this.taken.has(id)) return;
    if (!this.deps.isPairedUser(link.ownMid)) return;
    if (group && !fromMe) this.audience.set(chatId, { solo: false, at: Date.now() });
    if (message.undecryptable) return;
    const next = (message.type === 'image' || (message.type === 'file' && acceptsImage(message.filename)))
      && this.router.images.expects(JSON.stringify([chatId, speaker, '']));
    if (message.type !== 'text' && !next) return;
    const asked = next ? '/image' : this.requestIn(link, own, fromMe, speaker, text, mentions);
    const typed: TypedLine = { messageId: id, userId: speaker, text: asked ?? text.trim(), row, ...(message.reply_to ? { replyToId: message.reply_to } : {}) };
    if (!next && typed.text && !(await this.stillThere(link, chatId, typed))) {
      this.take(id);
      this.deps.onLog(`[lineSelf] message ${id} answers one that was unsent, not what stands above it — ignored`);
      return;
    }
    const said = asked ?? (fromMe ? await this.ownReply(link, chatId, typed) : null);
    if (said === null) return;
    if (group && !next && !(await this.answersHere(link, own, typed))) return;
    const linked = said === '' && message.reply_to ? await this.quotedLink(chatId, message.reply_to) : '';
    const choice = said ? this.delivery.menuLine(chatId, { ...typed, text: said }) : null;
    const explicit = asked !== null && isBotImageRequest(asked);
    const replyTo = next ? id : message.reply_to;
    const media = asked !== null && !linked && !choice && (!explicit || replyTo)
      ? await this.requestMediaOf(chatId, speaker, { id, text: asked, row, createdMs, explicitImage: explicit, ...(replyTo ? { replyTo } : {}) })
      : null;
    const originals = media?.senderId === speaker && media.quoted
      ? media.rows.filter((row) => !this.sentByYobi(row.id) && (row.kind === 'image' || (row.kind === 'file' && acceptsImage(row.fileName))))
      : [];
    const sources: ImageSource[] = await Promise.all(originals.map(async (row) => {
      const current = await pinSavedCopy(row);
      return {
        sizeBytes: row.sizeBytes,
        tempDir: this.selfDeps.mediaDir,
        load: async () => {
          const at = this.running(chatId);
          const service = await at.link.service();
          return fetchRow(await current(), 'upload', { chatId: at.chatId }, {
            download: service.downloadMessage?.bind(service), tokens: () => at.link.sender.tokens(),
          }, this.selfDeps.mediaDir ?? botMediaTempDir());
        },
      };
    }));
    const request = linked || said || (media ? defaultMediaPrompt(media, this.deps.getStrings()) : '');
    const solo = group && fromMe && (await this.isSolo(chatId));
    if (solo && request) await this.rememberHome(chatId);
    if (!request || this.taken.has(id) || this.links.get(link.id) !== link) return;
    this.take(id);
    const theirs = isLineDirectChat(own) && !fromMe;
    if (group && !fromMe) this.askedIn.set(speaker, chatId);
    else if (isLineDirectChat(own)) this.directChats.add(chatId);
    const event: LineSelfTextEvent = {
      userId: speaker,
      chatId: solo ? link.ownMid : chatId,
      chatKind: solo || theirs ? 'user' : 'group',
      text: request,
      mentionsBot: true,
      sentAt: createdMs,
      lineChatId: chatId,
      row,
      imageScope: chatId,
      ...(sources.length ? { imageSources: sources } : replyTo ? { imageMissing: true } : {}),
      ...(next ? { imageOnly: true } : {}),
      messageId: id,
      ...(message.reply_to ? { replyToId: message.reply_to } : {}),
      ...(linked ? { fromQuotedLink: true as const } : {}),
      ...(media ? { media } : {}),
      ...(media && !linked && !said ? { mediaOnly: true as const } : {}),
    };
    if (choice && !this.awaitsAnswer(event)) {
      await this.runChoice({ ...event, text: choice, replyToId: undefined });
      return;
    }
    this.dispatch(event);
  }

  private async stillThere(link: LineSelfAccountLink, chatId: string, line: TypedLine): Promise<boolean> {
    const id = this.delivery.answers(chatId, line);
    if (!id) return true;
    const { reader, close } = await (await link.service()).openFresh();
    try {
      const stored = reader.storedMessage(id);
      if (!stored) throw new Error(`cannot read message ${id}, which it answers`);
      if (stored.type !== 'unsent') return true;
    } finally {
      close();
    }
    this.delivery.takenBack(id);
    return this.delivery.answers(chatId, line) === undefined;
  }

  private async answersHere(link: LineSelfAccountLink, own: string, line: TypedLine): Promise<boolean> {
    const chatId = lineSelfChatKey(link.id, own);
    const keys = [...this.links.values()].filter((one) => this.deps.isPairedUser(one.ownMid)).map((one) => lineSelfChatKey(one.id, own));
    const account = keys.length > 1 ? this.delivery.accountFor(chatId, keys, line) : null;
    return account ? account === chatId : this.groupOwners.answers(link.id, own);
  }

  private async runChoice(event: LineSelfTextEvent): Promise<void> {
    const manages = Object.hasOwn(this.ownerCommands() ?? {}, parseBotCommand(event.text)?.name ?? '');
    const run = this.dispatchButtonLine(event);
    if (manages) await run;
    else void run.catch((err: unknown) => this.logFailed(event.messageId, err));
  }

  private logFailed(messageId: string, err: unknown): void {
    this.deps.onLog(`[lineSelf] message ${messageId} failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  private requestIn(link: LineSelfAccountLink, chatId: string, fromMe: boolean, speaker: string, text: string, mentions: WatchedMessage['mentions']): string | null {
    if (isLineDirectChat(chatId)) {
      if (chatId === link.ownMid) return null;
      return fromMe || speaker === chatId ? addressedText(text) : null;
    }
    if (!isLineGroupChat(chatId)) return null;
    const ours = mentions.map((mention) => (this.isOwnMid(mention.id) ? { ...mention, id: link.ownMid } : mention));
    return groupRequest(text, this.deps.isPairedUser(speaker) ? ours : [], link.ownMid);
  }

  private take(id: string): void {
    this.taken.add(id);
    if (this.taken.size > TAKEN_IDS_KEPT) this.taken.delete(this.taken.values().next().value as string);
  }

  private async quotedLink(key: string, id: string): Promise<string> {
    try {
      const { link, chatId } = this.running(key);
      const { reader, close } = await (await link.service()).openFresh();
      try {
        return singleLinkOf(targetMessage(reader, chatId, id, 'reply_to', 'replied to').message.content ?? '') ?? '';
      } finally {
        close();
      }
    } catch {
      return '';
    }
  }

  private async ownReply(link: LineSelfAccountLink, chatId: string, line: TypedLine): Promise<string | null> {
    if (!line.text || !isLineGroupChat(parseLineSelfChatKey(chatId).chatId)) return null;
    const awaited = this.delivery.menuLine(chatId, line) !== null
      || this.awaitsAnswer({ ...line, chatId: link.ownMid, lineChatId: chatId });
    return awaited && (await this.isSolo(chatId)) ? line.text : null;
  }

  private async rememberHome(chatId: string): Promise<void> {
    this.homeChat = chatId;
    if (this.homes.has(chatId)) return;
    this.homes.add(chatId);
    const title = await this.chatName(chatId).catch(() => undefined);
    this.deps.onGroupSeen?.({ chatId, chatKind: 'group', ...(title ? { title } : {}) });
  }

  private async isSolo(chatId: string): Promise<boolean> {
    const known = this.audience.get(chatId);
    if (known && Date.now() - known.at < AUDIENCE_TTL_MS) return known.solo;
    try {
      const at = this.running(chatId);
      const { reader, close } = await (await at.link.service()).openFresh();
      try {
        const list = reader.members(at.chatId);
        if (list.note || list.members.length === 0) return false;
        const solo = list.members.every((member) => member.is_me === true);
        this.audience.set(chatId, { solo, at: Date.now() });
        return solo;
      } finally {
        close();
      }
    } catch (err: unknown) {
      this.deps.onLog(`[lineSelf] could not read who is in ${chatId}: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  private async nameOf(mid: string, key = ''): Promise<string | undefined> {
    for (const link of this.links.values()) if (link.ownMid === mid) return link.ownName || undefined;
    const link = (key ? this.where(key)?.link : undefined) ?? this.primary();
    if (!link) return undefined;
    const name = await link.lend(async (service) => (await service.getReader()).displayNameOf(mid));
    return name && name !== mid ? name : undefined;
  }

  private async chatName(key: string): Promise<string | undefined> {
    const { link, chatId } = this.running(key);
    const name = await link.lend(async (service) => (await service.getReader()).listChats({ query: chatId, limit: 1 })[0]?.name ?? '');
    return name && name !== chatId ? name : undefined;
  }

  sentByYobi(messageId: string): boolean {
    for (const link of this.links.values()) if (link.sender.sentByBot(messageId)) return true;
    return sentThroughLine(messageId);
  }

  override async sendWhenReady(chatId: string, message: FlowBotMessage): Promise<void> {
    const { account } = parseLineSelfChatKey(chatId);
    if (account !== PC_ACCOUNT && this.selfDeps.freshLogin && this.deps.getEnabled() && this.selfDeps.readerEnabled()) {
      await this.selfDeps.freshLogin(account);
      await this.connectsSettled();
    }
    await super.sendWhenReady(chatId, message);
  }

  async sendToChat(chatId: string, message: FlowBotMessage): Promise<void> {
    if (this.links.size === 0) throw new Error('LINE PC bot is not running');
    const { picked, ...outgoing } = message;
    const target = await this.flowTarget(chatId, picked === true);
    try {
      await this.delivery.sendToTarget(target.id, outgoing);
    } catch (err: unknown) {
      throw await this.flowSendFailure(err, target);
    }
  }

  private async flowTarget(chatId: string, picked: boolean): Promise<{ id: string; name?: string }> {
    const { account, chatId: own } = parseLineSelfChatKey(chatId);
    if (account !== PC_ACCOUNT && !this.links.has(account)) {
      throw new FlowUserError('flow.error.lineSelfAccountOff', { name: account }, `The LINE PC Bot is off in the LINE account ${account}: turn it on for that account in Settings`);
    }
    if (this.isOwnMid(own)) {
      const home = await this.privateChat(await this.selfDeps.knownChats(), account === PC_ACCOUNT ? undefined : account);
      if (home) return { id: home };
      throw new FlowUserError('flow.error.lineSelfNoOwnGroup', {}, 'LINE PC has no chat with only you in it to send to: say "Yobi" once in a LINE group that has only you');
    }
    if (this.directChats.has(chatId)) return { id: chatId };
    const live = picked ? await this.liveChat(chatId) : null;
    if (live) return { id: chatId, name: live.name };
    const asked = picked ? undefined : this.askedIn.get(chatId);
    if (asked) return { id: asked };
    if ((await this.selfDeps.knownChats()).includes(chatId)) return { id: chatId };
    throw new FlowUserError('flow.error.lineSelfChatNotFound', { id: own }, `LINE PC has no chat ${chatId} to send to: no group or friend with that id on this computer`);
  }

  private async liveChat(chatId: string): Promise<LineSelfTargetOption | null> {
    if (!this.selfDeps.liveChat) return null;
    try {
      return await this.selfDeps.liveChat(chatId);
    } catch (err: unknown) {
      this.deps.onLog(`[lineSelf] could not look ${chatId} up in LINE's chats: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  private async flowSendFailure(err: unknown, target: { id: string; name?: string }): Promise<unknown> {
    if (!(err instanceof LineError)) return err;
    if (err.code === 'LINE_NOT_RUNNING') {
      return new FlowUserError('flow.error.lineSelfLineNotRunning', {}, 'LINE PC is not running on this computer: open LINE, sign in, then run again');
    }
    if (err.code !== 'E2EE_KEY_MISSING' && err.code !== 'E2EE_DISABLED') return err;
    const name = target.name ?? (await this.chatName(target.id).catch(() => undefined)) ?? (await this.nameOf(parseLineSelfChatKey(target.id).chatId, target.id).catch(() => undefined)) ?? target.id;
    return err.code === 'E2EE_KEY_MISSING'
      ? new FlowUserError('flow.error.lineSelfKeyMissing', { name }, `LINE PC has no key for ${target.id} yet: open that chat once in LINE PC, then run again`)
      : new FlowUserError('flow.error.lineSelfSealingOff', { name }, `${target.id} has Letter Sealing off, so Yobi sends no files there`);
  }

  protected async approvalText(userId: string): Promise<string> {
    const direct = [...this.directChats].some((key) => parseLineSelfChatKey(key).chatId === userId);
    return t(this.deps.getStrings(), direct ? 'bot.lineSelf.approvedDirect' : 'bot.lineSelf.approved');
  }

  protected pairingRequestedKey(inGroup: boolean): string {
    return inGroup ? 'bot.socket.groupPairingRequested' : 'bot.lineSelf.pairingRequested';
  }

  private async privateChat(known: readonly string[], account?: string): Promise<string> {
    const inAccount = (key: string): boolean => account === undefined || parseLineSelfChatKey(key).account === account;
    if (this.homeChat && inAccount(this.homeChat) && (await this.isSolo(this.homeChat))) return this.homeChat;
    for (const chatId of known) {
      if (inAccount(chatId) && (await this.isSolo(chatId))) return chatId;
    }
    return '';
  }
}
