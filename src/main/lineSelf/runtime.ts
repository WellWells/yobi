import type { LineSelfTargetOption, SocketBotAccountInfo } from '../../shared/types';
import { t } from '../i18n';
import { LineError } from '../line/errors';
import type { BotBuiltinRunResult } from '../botBuiltinCommands';
import { FlowUserError } from '../flow/userError';
import type { FlowBotMessage } from '../flow/types';
import { SocketBotRuntime, type SocketBotOutgoing, type SocketBotRuntimeDeps } from '../botChat/socketRuntime';
import { pageAnalyzeChoice, pageForwardForLine } from '../botChat/pageForward';
import { placeCardChoices } from '../botChat/placeCard';
import { answerBeforeList, videoListChoices } from '../botChat/videoList';
import { singleLinkOf } from '../../shared/linkQuestion';
import { targetMessage } from '../line/lineSendReply';
import type { BotAgentContext, BotAgentMedia, BotChatEvent, BotChatOutput, BotChatRouterDeps, BotPairingProfileInput } from '../botChat/types';
import { formatLineReply, formatLineText, verbatimLineText } from '../line/format';
import type { SendFilesRequest, SendRequest } from '../line/lineService';
import type { DownloadResult } from '../line/lineMediaRows';
import type { MessageDownloadRequest } from '../line/lineMessageDownload';
import type { SendFilesPlan } from '../line/lineSendFiles';
import type { SendPlan } from '../line/lineSendText';
import type { WatchedMessage } from '../line/ownMessages';
import { lineSendsSettled, sentThroughLine } from '../line/sentMessages';
import type { LineReader } from '../line/reader';
import { createLineSelfAdmin, LINE_SELF_OWNER_ONLY_COMMANDS, type LineSelfAdmin, type LineSelfAdminSource } from './admin';
import { lineSelfChatContext } from './chatContext';
import { defaultMediaPrompt, lineSelfMediaUnavailable, prepareLineSelfMedia } from './media';
import { requestMedia, type LineSelfMediaRef } from './mediaRows';
import { asksForAFile } from '../botChat/attachmentPlan';
import { BotConnectError, type BotRetryTiming } from '../botChat/botRetry';
import { isLineDirectChat, isLineGroupChat } from './chats';
import { lineSelfRunStatus } from './runStatus';
import { createLineSelfSender, type LineSelfFileOptions, type LineSelfQuote, type LineSelfSenderDeps } from './sender';
import { addressedText, groupRequest, isYobiReply, menuPick, numberedMenu, withReplyPrefix } from './text';
import { LineSelfWatcher, type LineSelfStore, type LineSelfWatcherDeps } from './watcher';
import { lineSelfChatKey, parseLineSelfChatKey, PC_ACCOUNT } from './accountKeys';
import { answeringOrder, GroupOwners, lendFrom, pcOnly, type LineSelfAccountLink, type LineSelfAccounts, type LineSelfAccountSource } from './accountWatchers';

export interface LineSelfTextEvent extends BotChatEvent {
  lineChatId: string;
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
  loginEnded?: (name: string) => void;
  ensureOwner: (owner: { userId: string; displayName?: string }) => Promise<void>;
  knownChats: () => Promise<readonly string[]>;
  liveChat?: (chatId: string) => Promise<LineSelfTargetOption | null>;
  pictureFile?: (url: string) => Promise<string>;
  photoFile?: (file: string) => Promise<string>;
  uploadFallbackUrl?: () => string;
  appModelUrl?: () => string;
  mediaDir?: string;
  admin?: LineSelfAdminSource;
  platformSupported?: () => boolean;
  watcher?: Partial<Pick<LineSelfWatcherDeps, 'statMs' | 'now' | 'intervalMs'>>;
  sender?: Partial<Pick<LineSelfSenderDeps, 'gapMs' | 'sleep' | 'now'>>;
}

const AUDIENCE_TTL_MS = 60_000;
const MENU_TTL_MS = 30 * 60_000;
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
  private readonly menus = new Map<string, { lines: string[]; at: number }>();
  private readonly askedIn = new Map<string, string>();
  private readonly directChats = new Set<string>();
  private homeChat = '';
  private readonly homes = new Set<string>();
  private readonly adminMenus: LineSelfAdmin;

  constructor(private readonly selfDeps: LineSelfRuntimeDeps) {
    super('lineSelf', { ...selfDeps, groupPairingRequests: true, groupCommands: true });
    const asked = (event: BotChatEvent): LineSelfTextEvent => event as LineSelfTextEvent;
    this.adminMenus = createLineSelfAdmin({
      source: () => selfDeps.admin,
      ownMid: () => this.primary()?.ownMid ?? '',
      isOwner: (mid) => this.isOwnMid(mid),
      isFlowAdmin: (chatId, userId) => selfDeps.isFlowAdmin?.(chatId, userId) ?? Promise.resolve(false),
      getStrings: selfDeps.getStrings,
      send: (event, message) => this.sendToTarget(asked(event).lineChatId, {
        text: message.text,
        buttons: message.buttons,
        ...(asked(event).messageId ? { replyTo: asked(event).messageId } : {}),
      }),
      reply: (event, text) => this.post(asked(event).lineChatId, text, { replyTo: asked(event).messageId }),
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
      await this.sendToTarget(target, notice(true), { unlessMenuOpen: notice(false) });
    })().catch((err: unknown) => this.deps.onLog(`[lineSelf] could not post ${user.userId}'s request: ${err instanceof Error ? err.message : String(err)}`));
  }

  protected output(): BotChatOutput<LineSelfTextEvent> {
    return {
      reply: (event, text) => this.post(event.lineChatId, text, { replyTo: event.messageId }),
      push: (event, text) => this.post(event.lineChatId, text, { replyTo: event.messageId }),
      quietStart: true,
      pairingCodes: false,
      listsOwnerCommand: (name, userId) => !LINE_SELF_OWNER_ONLY_COMMANDS.has(name) || this.isOwnMid(userId),
      pushResult: (event, result) => this.pushResult(event, result),
      displayName: (event) => this.nameOf(event.userId, event.lineChatId),
      groupName: (chatId) => this.chatName(chatId),
      replyRef: (event) => event.messageId,
      agentContext: (event, input) => this.agentContext(event, input),
      agentMedia: (event, targetUrl) => this.agentMedia(event, targetUrl),
      runStatus: (event, board) => lineSelfRunStatus(board, {
        solo: event.chatKind === 'user' && isLineGroupChat(parseLineSelfChatKey(event.lineChatId).chatId),
        send: (text) => this.post(event.lineChatId, text),
        getStrings: this.deps.getStrings,
      }),
    };
  }

  private async agentMedia(event: LineSelfTextEvent, targetUrl: string): Promise<BotAgentMedia | null> {
    if (!event.media || !this.deps.isPairedUser(event.userId)) return null;
    const aboutMedia = event.media.quoted || event.mediaOnly === true;
    let media: BotAgentMedia;
    try {
      media = await this.prepareMedia(event.media, event, targetUrl);
    } catch (err: unknown) {
      this.deps.onLog(`[lineSelf] could not prepare the media of message ${event.messageId}: ${err instanceof Error ? err.message : String(err)}`);
      return aboutMedia ? lineSelfMediaUnavailable(targetUrl, this.deps.getStrings()) : null;
    }
    if (!media.refusal || aboutMedia) return media;
    this.deps.onLog(`[lineSelf] the file before message ${event.messageId} cannot be read — answering its words alone`);
    return null;
  }

  private async prepareMedia(ref: LineSelfMediaRef, event: LineSelfTextEvent, targetUrl: string): Promise<BotAgentMedia> {
    const { link, chatId } = this.running(event.lineChatId);
    const service = await link.service();
    const download = service.downloadMessage?.bind(service);
    const effective = targetUrl || (this.selfDeps.appModelUrl?.() ?? '');
    const forTools = asksForAFile(event.text ?? '');
    const media = await prepareLineSelfMedia(ref, { chatId, userId: event.userId, targetUrl: effective, forTools }, {
      ...(download ? { download } : {}),
      tokens: () => link.sender.tokens(),
      fallbackUrl: this.selfDeps.uploadFallbackUrl?.() ?? '',
      strings: this.deps.getStrings(),
      onLog: this.deps.onLog,
      ...(this.selfDeps.mediaDir ? { dir: this.selfDeps.mediaDir } : {}),
    });
    return media.targetUrl === effective ? { ...media, targetUrl } : media;
  }

  private async requestMediaOf(chatId: string, speaker: string, request: { id: string; createdMs: number; replyTo?: string }): Promise<LineSelfMediaRef | null> {
    const at = this.where(chatId);
    if (!at || !this.deps.isPairedUser(speaker)) return null;
    if (this.deps.hasPendingAgentAsk(chatId, speaker) || this.deps.hasPendingAgentAsk(at.link.ownMid, speaker)) return null;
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
      const ownGroup = event.chatKind === 'user' && isLineGroupChat(chatId);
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
    const s = this.deps.getStrings();
    const supported = (this.selfDeps.platformSupported ?? (() => process.platform === 'win32'))();
    if (!supported && (!this.selfDeps.accounts || await this.selfDeps.coreProblem())) throw new BotConnectError(t(s, 'bot.lineSelf.windowsOnly'), { fatal: true });
    if (!this.selfDeps.readerEnabled()) throw new BotConnectError(t(s, 'bot.lineSelf.readerOff'), { fatal: true });
    if (await this.selfDeps.coreProblem()) throw new BotConnectError(t(s, 'bot.lineSelf.coreMissing'), { fatal: true });
    const wanted = this.selfDeps.accounts ? await this.selfDeps.accounts() : pcOnly(this.selfDeps.service, this.selfDeps.scanTokens);
    const list = wanted.list.filter((a) => supported || a.id !== PC_ACCOUNT);
    if (list.length === 0) throw new BotConnectError(t(s, supported ? noAccountKey(wanted.none) : 'bot.lineSelf.windowsOnly'), { fatal: true });
    this.scope = wanted.scope;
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
      send: (req) => lend((service) => service.send(req)),
      sendFiles: (req) => lend((service) => service.sendFiles(req)),
      scanTokens: source.scanTokens,
      ...(this.selfDeps.photoFile ? { photoFile: this.selfDeps.photoFile } : {}),
      onLog: this.deps.onLog,
      ...this.selfDeps.sender,
    });
    const watcher = new LineSelfWatcher({
      store: {
        openFresh: async () => {
          if (!this.selfDeps.readerEnabled()) throw new Error('the LINE connector is off');
          return (await source.service()).openFresh();
        },
        databasePath: async () => (await source.service()).databasePath(),
      },
      ownMid,
      onMessages: (rows) => this.onRows(source.id, rows),
      onLog: this.deps.onLog,
      ...this.selfDeps.watcher,
    });
    await watcher.start();
    return { ...source, ownMid, ownName, sender, watcher, lend };
  }

  private loginEnded(accountId: string): void {
    const link = this.links.get(accountId);
    if (!link || accountId === PC_ACCOUNT) return;
    link.watcher.stop();
    link.sender.reset();
    this.links.delete(accountId);
    this.groupOwners.clear();
    this.deps.onLog(`[lineSelf] LINE ended the sign-in of ${link.name}; the Bot no longer answers there until it is signed in again`);
    this.selfDeps.loginEnded?.(link.name);
  }

  protected async disconnect(): Promise<void> {
    this.stopHearingEnds?.();
    this.stopHearingEnds = null;
    for (const link of this.links.values()) {
      link.watcher.stop();
      link.sender.reset();
    }
    this.links.clear();
    this.groupOwners.clear();
    this.taken.clear();
    this.audience.clear();
    this.menus.clear();
    this.homes.clear();
  }

  async poll(): Promise<void> {
    for (const link of [...this.links.values()]) await link.watcher.tick(true);
  }

  private primary(): LineSelfAccountLink | undefined {
    return this.links.values().next().value;
  }

  private isOwnMid(mid: string): boolean {
    for (const link of this.links.values()) if (link.ownMid === mid) return true;
    return false;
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
      return reader.members(chatId).members.some((member) => member.is_me === true);
    } finally {
      close();
    }
  }

  private async onRows(accountId: string, rows: WatchedMessage[]): Promise<void> {
    for (const row of rows) {
      const link = this.links.get(accountId);
      if (!link) return;
      try {
        await this.onRow(link, row);
      } catch (err: unknown) {
        this.deps.onLog(`[lineSelf] message ${row.message.id ?? ''} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private async onRow(link: LineSelfAccountLink, { chatId: own, createdMs, message, mentions }: WatchedMessage): Promise<void> {
    const text = message.content ?? '';
    const id = message.id ?? '';
    const fromMe = message.from_me === true;
    const speaker = fromMe ? link.ownMid : message.sender_id ?? '';
    if (fromMe && id && !isYobiReply(text) && !this.sentByYobi(id)) await lineSendsSettled();
    if (!id || !speaker || isYobiReply(text) || this.sentByYobi(id) || this.taken.has(id)) return;
    if (!this.deps.isPairedUser(link.ownMid)) return;
    const chatId = lineSelfChatKey(link.id, own);
    const group = isLineGroupChat(own);
    if (group && !fromMe) this.audience.set(chatId, { solo: false, at: Date.now() });
    if (message.type !== 'text' || message.undecryptable) return;
    if (group && !(await this.groupOwners.answers(link.id, own))) return;
    const asked = this.requestIn(link, own, fromMe, speaker, text, mentions);
    const said = asked ?? (await this.ownReply(link, chatId, fromMe, text));
    const linked = said === '' && message.reply_to ? await this.quotedLink(chatId, message.reply_to) : '';
    const media = asked !== null && !linked
      ? await this.requestMediaOf(chatId, speaker, { id, createdMs, ...(message.reply_to ? { replyTo: message.reply_to } : {}) })
      : null;
    const request = linked || said || (media ? defaultMediaPrompt(media, this.deps.getStrings()) : '');
    if (!request) return;
    this.take(id);
    const solo = group && fromMe && (await this.isSolo(chatId));
    const theirs = isLineDirectChat(own) && !fromMe;
    if (solo) await this.rememberHome(chatId);
    else if (group && !fromMe) this.askedIn.set(speaker, chatId);
    else if (isLineDirectChat(own)) this.directChats.add(chatId);
    const event: LineSelfTextEvent = {
      userId: speaker,
      chatId: solo ? link.ownMid : chatId,
      chatKind: solo || theirs ? 'user' : 'group',
      text: request,
      mentionsBot: true,
      sentAt: createdMs,
      lineChatId: chatId,
      messageId: id,
      ...(message.reply_to ? { replyToId: message.reply_to } : {}),
      ...(linked ? { fromQuotedLink: true as const } : {}),
      ...(media ? { media } : {}),
      ...(media && !linked && !said ? { mediaOnly: true as const } : {}),
    };
    const line = this.menuLine(chatId, request);
    if (line && !this.deps.hasPendingAgentAsk(event.chatId, event.userId)) {
      await this.dispatchButtonLine({ ...event, text: line });
      return;
    }
    this.dispatch(event);
  }

  private requestIn(link: LineSelfAccountLink, chatId: string, fromMe: boolean, speaker: string, text: string, mentions: WatchedMessage['mentions']): string | null {
    if (isLineDirectChat(chatId)) {
      if (chatId === link.ownMid) return null;
      return fromMe || speaker === chatId ? addressedText(text) : null;
    }
    if (!isLineGroupChat(chatId)) return null;
    return groupRequest(text, this.deps.isPairedUser(speaker) ? mentions : [], link.ownMid);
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

  private async ownReply(link: LineSelfAccountLink, chatId: string, fromMe: boolean, text: string): Promise<string | null> {
    const line = text.trim();
    if (!fromMe || !line || !isLineGroupChat(parseLineSelfChatKey(chatId).chatId)) return null;
    const awaited = this.menuLine(chatId, line) !== null || this.deps.hasPendingAgentAsk(link.ownMid, link.ownMid);
    return awaited && (await this.isSolo(chatId)) ? line : null;
  }

  private async rememberHome(chatId: string): Promise<void> {
    this.homeChat = chatId;
    if (this.homes.has(chatId)) return;
    this.homes.add(chatId);
    const title = await this.chatName(chatId).catch(() => undefined);
    this.deps.onGroupSeen?.({ chatId, chatKind: 'group', ...(title ? { title } : {}) });
  }

  private openMenu(chatId: string): { lines: string[]; at: number } | undefined {
    const menu = this.menus.get(chatId);
    if (menu && Date.now() - menu.at > MENU_TTL_MS) {
      this.menus.delete(chatId);
      return undefined;
    }
    return menu;
  }

  private menuLine(chatId: string, text: string): string | null {
    const menu = this.openMenu(chatId);
    return menu ? menuPick(text, menu.lines) : null;
  }

  private async isSolo(chatId: string): Promise<boolean> {
    const known = this.audience.get(chatId);
    if (known && Date.now() - known.at < AUDIENCE_TTL_MS) return known.solo;
    let solo = false;
    try {
      const at = this.running(chatId);
      const { reader, close } = await (await at.link.service()).openFresh();
      try {
        const list = reader.members(at.chatId);
        solo = !list.note && list.members.length > 0 && list.members.every((member) => member.is_me === true);
      } finally {
        close();
      }
    } catch (err: unknown) {
      this.deps.onLog(`[lineSelf] could not read who is in ${chatId}: ${err instanceof Error ? err.message : String(err)}`);
    }
    this.audience.set(chatId, { solo, at: Date.now() });
    return solo;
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

  private async pushResult(event: LineSelfTextEvent, result: BotBuiltinRunResult): Promise<boolean> {
    const s = this.deps.getStrings();
    const quote = { replyTo: event.messageId };
    if (result.ok && result.pageForward) {
      const choice = pageAnalyzeChoice(result.pageForward, s);
      await this.sendToTarget(event.lineChatId, {
        text: pageForwardForLine(result.pageForward, s, Array.from(withReplyPrefix(numberedMenu('x', [choice.label]))).length),
        pictures: result.pageForward.images,
        buttons: [choice],
        ...(event.messageId ? { replyTo: event.messageId } : {}),
      });
      return true;
    }
    if (result.ok && result.placeCard) {
      const covered = (await this.sendFilesTo(event.lineChatId, result.files ?? [], quote)) > 0;
      await this.sendToTarget(event.lineChatId, {
        text: result.text,
        buttons: placeCardChoices(result.placeCard, s),
        ...(!covered && event.messageId ? { replyTo: event.messageId } : {}),
      });
      return true;
    }
    if (result.ok && result.videoList) {
      const before = answerBeforeList(result);
      if (before) await this.pushResult(event, before);
      await this.sendToTarget(event.lineChatId, {
        text: result.videoList.plain,
        buttons: videoListChoices(result.videoList),
        ...(!before && event.messageId ? { replyTo: event.messageId } : {}),
      });
      return true;
    }
    if (result.ok && result.verbatim) {
      const verbatim = verbatimLineText(result.text);
      if (verbatim === null) return false;
      await this.post(event.lineChatId, verbatim, quote);
      return true;
    }
    const files = result.ok ? result.files ?? [] : [];
    const documents = result.ok ? result.documents ?? [] : [];
    const leadPhotos = result.ok ? result.leadPhotos ?? [] : [];
    const leadSent = leadPhotos.length > 0 && (await this.sendFilesTo(event.lineChatId, leadPhotos, quote)) > 0;
    const firstQuote = leadSent ? {} : quote;
    const withText = !result.ok || Boolean(result.text.trim()) || files.length + documents.length === 0;
    if (withText) {
      const text = result.ok
        ? formatLineReply(result.text, t(s, 'bot.chat.emptyResponse'))
        : `${t(s, 'bot.chat.runFailed', { provider: result.providerLabel })}\n${result.text}`;
      await this.post(event.lineChatId, text, firstQuote);
    }
    await this.postFiles(event.lineChatId, files, withText ? {} : firstQuote);
    await this.postFiles(event.lineChatId, documents, { asFile: true, ...(withText || files.length > 0 ? {} : firstQuote) });
    return true;
  }

  private async postFiles(chatId: string, paths: readonly string[], options: LineSelfFileOptions = {}): Promise<number> {
    if (paths.length === 0) return 0;
    const delivered = await this.sendFilesTo(chatId, paths, options);
    const missed = paths.length - delivered;
    if (missed > 0) await this.post(chatId, t(this.deps.getStrings(), 'bot.lineSelf.filesOnComputer', { count: String(missed) }));
    return delivered;
  }

  sentByYobi(messageId: string): boolean {
    for (const link of this.links.values()) if (link.sender.sentByBot(messageId)) return true;
    return sentThroughLine(messageId);
  }

  private async sendFilesTo(key: string, paths: readonly string[], options: LineSelfFileOptions = {}): Promise<number> {
    const at = this.where(key);
    return at ? at.link.sender.sendFiles(at.chatId, paths, options) : 0;
  }

  async sendToChat(chatId: string, message: FlowBotMessage): Promise<void> {
    if (this.links.size === 0) throw new Error('LINE PC bot is not running');
    const { picked, ...outgoing } = message;
    const target = await this.flowTarget(chatId, picked === true);
    try {
      await this.sendToTarget(target.id, outgoing);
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
    const asked = this.askedIn.get(chatId);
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

  private async sendToTarget(target: string, message: SocketBotOutgoing, options: { unlessMenuOpen?: SocketBotOutgoing } = {}): Promise<void> {
    const at = this.where(target);
    if (!at) throw new Error('LINE PC bot is not running');
    const buttons = message.buttons ?? [];
    const files = message.files ?? [];
    const { photos, links } = await this.picturesAsPhotos(message.pictures ?? []);
    const taken = (): boolean => Boolean(this.openMenu(target)) || this.deps.hasPendingAgentAsk(at.link.ownMid, at.link.ownMid);
    if (options.unlessMenuOpen && buttons.length > 0 && taken()) {
      await this.sendToTarget(target, options.unlessMenuOpen);
      return;
    }
    const body = formatLineText([message.text, ...links].filter(Boolean).join('\n'));
    if (buttons.length > 0) this.menus.set(target, { lines: buttons.map((button) => button.line), at: Date.now() });
    const withText = Boolean(body.trim()) || buttons.length > 0 || files.length + photos.length === 0;
    const quote = message.replyTo ? { replyTo: message.replyTo } : {};
    let went = 0;
    if (photos.length > 0) went += await at.link.sender.sendFiles(at.chatId, photos, quote);
    if (withText) {
      await this.post(target, numberedMenu(body, buttons.map((button) => button.label)), { throwOnFailure: true, ...(went === 0 ? quote : {}) });
      went += 1;
    }
    went += await this.postFiles(target, files, went === 0 ? quote : {});
    const count = files.length + photos.length;
    if (went === 0 && count > 0) {
      throw new FlowUserError('flow.error.lineSelfFilesUnsent', { count: String(count) }, `LINE PC could not send any of the ${count} file(s), and this step has no message, so nothing was sent`);
    }
  }

  private async picturesAsPhotos(pictures: readonly string[]): Promise<{ photos: string[]; links: string[] }> {
    const photos: string[] = [];
    const links: string[] = [];
    for (const url of pictures) {
      const file = (await this.selfDeps.pictureFile?.(url).catch(() => '')) ?? '';
      if (file) photos.push(file);
      else links.push(url);
    }
    return { photos, links };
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

  private async post(chatId: string, text: string, options: LineSelfQuote & { throwOnFailure?: boolean } = {}): Promise<void> {
    const at = this.where(chatId);
    if (!at) {
      this.deps.onLog('[lineSelf] send skipped — not connected');
      return;
    }
    try {
      await at.link.sender.send(at.chatId, withReplyPrefix(text), options.replyTo ? { replyTo: options.replyTo } : {});
    } catch (err: unknown) {
      this.deps.onLog(`⚠️ [lineSelf] could not send to ${chatId}:${err instanceof Error ? err.message : String(err)}`);
      if (options.throwOnFailure) throw err;
    }
  }
}
