import type { SocketBotAccountInfo } from '../../shared/types';
import { BotConnectError, connectWithin } from '../botChat/botRetry';
import { remoteSource } from '../botChat/imageAttachments';
import { readUploadFiles, refusedFilesText, textWithLinks, type ChatUploads } from '../botChat/files';
import { t } from '../i18n';
import { botChatKey, withAnswerFiles } from '../botBuiltinCommands';
import type { BotBuiltinRunResult } from '../botBuiltinCommands';
import { SocketBotRuntime, type SocketBotOutgoing, type SocketBotRuntimeDeps } from '../botChat/socketRuntime';
import type { BotChatOutput } from '../botChat/types';
import { beforeSending, sendPieces } from '../botChat/partlySent';
import {
  CHOICE_BUTTON_PREFIX,
  LINE_BUTTON_PREFIX,
  buttonData,
  createBotButtonRegistry,
  parseButtonData,
  type ChoicePress,
} from '../botChat/buttons';
import { pageAnalyzeChoice, pageForwardForChat } from '../botChat/pageForward';
import { placeCardChoices } from '../botChat/placeCard';
import { answerBeforeList, videoListChoices } from '../botChat/videoList';
import { discordVerbatim } from '../../shared/botVerbatim';
import { unfoldExpandableQuotes } from '../../shared/expandableQuote';
import { DiscordGateway, type GatewaySocketFactory } from './gateway';
import { DiscordApiError, createDiscordRest, type DiscordActionRow, type DiscordButton, type DiscordRest } from './rest';
import { discordImageCommand, buttonPressEvent, parseDiscordButtonPress, parseDiscordMessage, type DiscordButtonPress, type DiscordTextEvent } from './events';
import {
  DISCORD_FILES_MAX,
  DISCORD_FILE_MAX_BYTES,
  DISCORD_LABEL_MAX,
  DISCORD_MESSAGE_MAX,
  DISCORD_ROWS,
  DISCORD_ROW_BUTTONS,
  discordMessages,
} from './format';

const INVITE_PERMISSIONS = String((1n << 10n) | (1n << 11n) | (1n << 14n) | (1n << 15n) | (1n << 16n) | (1n << 38n));
const READY_TIMEOUT_MS = 20_000;

export function discordInviteUrl(applicationId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(applicationId)}&scope=bot&permissions=${INVITE_PERMISSIONS}`;
}

export interface DiscordRuntimeDeps extends SocketBotRuntimeDeps<DiscordTextEvent> {
  socketFactory?: GatewaySocketFactory;
  createRest?: (token: string, stopped: AbortSignal) => DiscordRest;
}

type ButtonSpec = NonNullable<SocketBotOutgoing['buttons']>[number];
type Answering = Pick<SocketBotOutgoing, 'replyTo' | 'signal'>;

function answering(event: DiscordTextEvent, signal: AbortSignal | undefined): Answering {
  return { ...(event.messageId ? { replyTo: event.messageId } : {}), ...(signal ? { signal } : {}) };
}

function truncateLabel(label: string): string {
  const chars = [...label.trim()];
  return chars.length <= DISCORD_LABEL_MAX ? chars.join('') : `${chars.slice(0, DISCORD_LABEL_MAX - 1).join('')}…`;
}

export function discordButtonRows(buttons: ReadonlyArray<{ label: string; customId: string; rowStart?: boolean }>): DiscordActionRow[] {
  const rows: DiscordButton[][] = [];
  for (const button of buttons) {
    const last = rows[rows.length - 1];
    if (!last || button.rowStart || last.length >= DISCORD_ROW_BUTTONS) rows.push([]);
    rows[rows.length - 1]!.push({ type: 2, style: 2, label: truncateLabel(button.label), custom_id: button.customId });
  }
  return rows.slice(0, DISCORD_ROWS).map((components) => ({ type: 1, components }));
}

export class DiscordRuntime extends SocketBotRuntime<DiscordTextEvent> {
  private rest: DiscordRest | null = null;
  private gateway: DiscordGateway | null = null;
  private botId = '';
  private readonly buttons = createBotButtonRegistry();
  private readonly groupNames = new Map<string, string>();

  constructor(private readonly discordDeps: DiscordRuntimeDeps) {
    super('discord', discordDeps);
  }

  protected ownerCommands() {
    return {
      registerimage: async (event: DiscordTextEvent) => {
        const s = this.deps.getStrings();
        const rest = this.rest;
        if (!rest?.registerImageCommand || event.chatKind !== 'user'
          || !(await this.deps.isFlowAdmin?.(event.chatId, event.userId))) return;
        let message = t(s, 'imageTools.disabled');
        if (this.deps.imageToolsEnabled?.() !== false) {
          try {
            const created = await rest.registerImageCommand(this.botId, t(s, 'bot.chat.image.command'));
            message = t(s, created ? 'bot.chat.image.registered' : 'bot.chat.image.existing');
          } catch {
            message = t(s, 'bot.chat.image.registerFailed');
          }
        }
        await this.post(event.channelId, { text: message });
      },
    };
  }

  protected output(): BotChatOutput<DiscordTextEvent> {
    return {
      reply: (event, text, signal) => this.post(event.channelId, { text, ...answering(event, signal) }),
      push: (event, text, signal) => this.post(event.channelId, { text, ...answering(event, signal) }),
      pushResult: (event, result, signal) => this.pushResult(event, result, signal),
      displayName: async (event) => event.displayName,
      groupName: (chatId) => this.groupName(chatId),
      replyRef: (event) => event.messageId,
      sendImage: (event, message) => this.post(event.channelId, { ...message, imageCompression: 'original', required: true, replyTo: event.messageId }),
    };
  }

  protected async connect(secrets: Record<string, string>): Promise<SocketBotAccountInfo> {
    const token = secrets.botToken ?? '';
    const stopped = this.connectionSignal;
    const rest = this.discordDeps.createRest?.(token, stopped) ?? createDiscordRest(token, undefined, stopped);
    let me;
    try {
      me = await connectWithin(rest.getMe());
    } catch (err: unknown) {
      if (err instanceof DiscordApiError && err.status === 401) throw new BotConnectError(t(this.deps.getStrings(), 'bot.discord.tokenInvalid'), { fatal: true });
      throw err;
    }
    this.rest = rest;
    this.botId = me.id;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new BotConnectError(t(this.deps.getStrings(), 'bot.socket.connectTimeout'))), READY_TIMEOUT_MS);
      const gateway = new DiscordGateway({
        token,
        onLog: this.deps.onLog,
        ...(this.discordDeps.socketFactory ? { socketFactory: this.discordDeps.socketFactory } : {}),
        onConnected: () => {
          clearTimeout(timer);
          resolve();
        },
        onFatal: (code) => {
          clearTimeout(timer);
          const message = t(this.deps.getStrings(), code === 4004 ? 'bot.discord.tokenInvalid' : 'bot.discord.gatewayRefused', { code: String(code) });
          if (this.gateway === gateway) this.fail(message);
          reject(new BotConnectError(message, { fatal: true }));
        },
        onDispatch: (type, data) => this.onDispatch(type, data),
      });
      this.gateway = gateway;
      gateway.start();
    });
    return { id: me.id, name: me.global_name || me.username, inviteUrl: discordInviteUrl(me.id) };
  }

  protected async disconnect(): Promise<void> {
    this.gateway?.stop();
    this.gateway = null;
    this.rest = null;
    this.botId = '';
    this.buttons.clear();
    this.groupNames.clear();
  }

  private onDispatch(type: string, data: unknown): void {
    if (type === 'MESSAGE_CREATE') this.onMessage(data);
    else if (type === 'INTERACTION_CREATE') void this.onInteraction(data);
  }

  private onMessage(data: unknown): void {
    const event = parseDiscordMessage(data, this.botId);
    if (!event) return;
    if (event.imageFiles?.length) {
      event.imageSources = event.imageFiles.map((file) => remoteSource(file, 'discord'));
      event.imageOnly = !event.text && this.router.expectsImage(event);
    }
    if (!event.text && !event.imageOnly) {
      if (event.hasAttachments && event.chatKind === 'user' && this.deps.isPairedUser(event.userId)) {
        void this.post(event.channelId, { text: t(this.deps.getStrings(), 'bot.socket.attachmentsUnsupported'), ...(event.messageId ? { replyTo: event.messageId } : {}) });
      }
      if (event.chatKind === 'user' || !event.mentionsBot) return;
    }
    this.dispatch(event);
  }

  private async onInteraction(data: unknown): Promise<void> {
    const rest = this.rest;
    const command = discordImageCommand(data);
    if (command && rest) {
      const { event } = command;
      if (this.deps.isBlocked?.(event.userId) || (event.chatKind === 'group' && this.deps.isGroupPending?.(event.chatId))) return;
      await rest.answerInteraction(command.id, command.token, {
        type: 4, data: { content: '/image', flags: 64 },
      }).catch(() => undefined);
      if (event.imageFiles) event.imageSources = event.imageFiles.map((file) => remoteSource(file, 'discord'));
      this.dispatch(event);
      return;
    }
    const press = parseDiscordButtonPress(data);
    if (!press || !rest) return;
    const parsed = parseButtonData(press.customId);
    const blocked = Boolean(this.deps.isBlocked?.(press.userId));
    const choice = parsed && !blocked && parsed.prefix === CHOICE_BUTTON_PREFIX && parsed.index !== undefined
      ? this.choiceOutcome(press, parsed.token, parsed.index)
      : null;
    const response = choice?.outcome.kind === 'notYours'
      ? { type: 4 as const, data: { content: t(this.deps.getStrings(), 'bot.socket.questionGone'), flags: 64 as const } }
      : { type: 6 as const };
    await rest.answerInteraction(press.interactionId, press.interactionToken, response).catch((err: unknown) => {
      this.deps.onLog(`[discord] could not acknowledge a button press: ${err instanceof Error ? err.message : String(err)}`);
    });
    if (!parsed || blocked) return;
    if (parsed.prefix === LINE_BUTTON_PREFIX) {
      const line = this.buttons.lineOf(parsed.token);
      if (!line) {
        await this.post(press.channelId, { text: t(this.deps.getStrings(), 'bot.socket.buttonExpired') });
        return;
      }
      await this.dispatchButtonLine(buttonPressEvent(press, line));
      return;
    }
    if (choice) await this.pressChoice(press, choice);
  }

  private choiceOutcome(press: DiscordButtonPress, token: string, index: number): { event: DiscordTextEvent; outcome: ChoicePress } {
    const event = buttonPressEvent(press, '');
    return { event, outcome: this.buttons.pressChoice(token, index, botChatKey('discord', event.chatId, event.userId), this.pendingRunId(event)) };
  }

  private async pressChoice(press: DiscordButtonPress, { event, outcome }: { event: DiscordTextEvent; outcome: ChoicePress }): Promise<void> {
    if (outcome.kind === 'notYours') return;
    const s = this.deps.getStrings();
    if (outcome.kind === 'stale') {
      if (press.messageId) await this.rest?.editMessage(press.channelId, press.messageId, { components: [] }).catch(() => undefined);
      await this.post(press.channelId, { text: t(s, 'bot.socket.questionGone') });
      return;
    }
    if (press.messageId) {
      const chosen = discordButtonRows([{ label: t(s, 'bot.socket.chosen', { choice: outcome.text }), customId: 'done:chosen' }]);
      chosen[0]!.components[0]!.disabled = true;
      await this.rest?.editMessage(press.channelId, press.messageId, { components: chosen }).catch(() => undefined);
    }
    await this.dispatchAnswer(event, outcome);
  }

  private async pushResult(event: DiscordTextEvent, result: BotBuiltinRunResult, signal?: AbortSignal): Promise<boolean> {
    if (result.awaitingAnswer && !this.rest) return false;
    if (result.awaitingAnswer) this.buttons.retireChoices(botChatKey('discord', event.chatId, event.userId));
    const s = this.deps.getStrings();
    const own = answering(event, signal);
    const question = result.ok ? result.question : undefined;
    if (result.ok && result.verbatim) {
      const text = discordVerbatim(unfoldExpandableQuotes(question?.text ?? result.text));
      if (text.length > DISCORD_MESSAGE_MAX) return false;
      await this.sendQuestion(event, text, question?.runId, question?.choices ?? [], own);
      return true;
    }
    if (question && question.choices.length > 0) {
      const [text = ''] = discordMessages(question.text);
      await this.sendQuestion(event, text, question.runId, question.choices, own);
      return true;
    }
    if (!result.ok) {
      await this.post(event.channelId, { text: `${t(s, 'bot.chat.runFailed', { provider: result.providerLabel })}\n${result.text}`, ...own });
      return true;
    }
    if (result.pageForward) {
      await this.post(event.channelId, {
        text: pageForwardForChat(result.pageForward, s),
        pictures: result.pageForward.images,
        buttons: [pageAnalyzeChoice(result.pageForward, s)],
        ...own,
      }, { markdown: true });
      return true;
    }
    if (result.videoList) {
      const before = answerBeforeList(result);
      if (before) await this.pushResult(event, before, signal);
      await this.post(event.channelId, {
        text: result.videoList.text,
        buttons: videoListChoices(result.videoList),
        ...own,
        ...(before ? { replyTo: undefined } : {}),
      }, { markdown: true });
      return true;
    }
    await this.post(event.channelId, {
      text: result.text.trim() ? result.text : t(s, 'bot.chat.emptyResponse'),
      ...withAnswerFiles(result),
      ...(result.placeCard ? { buttons: placeCardChoices(result.placeCard, s) } : {}),
      ...own,
    }, { markdown: true });
    return true;
  }

  private async sendQuestion(event: DiscordTextEvent, text: string, runId: string | undefined, choices: readonly string[], own: Answering): Promise<void> {
    const rest = this.rest;
    if (!rest) return;
    const usable = runId ? choices.slice(0, DISCORD_ROWS * DISCORD_ROW_BUTTONS) : [];
    const token = runId && usable.length > 0 ? this.buttons.registerChoices(botChatKey('discord', event.chatId, event.userId), runId, usable) : '';
    const components = token
      ? discordButtonRows(usable.map((choice, index) => ({ label: choice, customId: buttonData(CHOICE_BUTTON_PREFIX, token, index) })))
      : [];
    await rest.sendMessage(event.channelId, {
      content: text,
      ...(components.length ? { components } : {}),
      ...(own.replyTo ? { message_reference: { message_id: own.replyTo, fail_if_not_exists: false } } : {}),
    }, own.signal);
    if (token) this.deps.onAgentAskShown?.(event.chatId, event.userId, { numbered: false });
  }

  private async groupName(channelId: string): Promise<string | undefined> {
    const known = this.groupNames.get(channelId);
    if (known) return known;
    const rest = this.rest;
    if (!rest) return undefined;
    const channel = await rest.getChannel(channelId);
    const server = channel.guild_id ? await rest.getGuildName(channel.guild_id).catch(() => '') : '';
    const name = [server, channel.name ? `#${channel.name}` : ''].filter(Boolean).join(' ');
    if (name) this.groupNames.set(channelId, name);
    return name || undefined;
  }

  async sendToChat(chatId: string, message: SocketBotOutgoing): Promise<void> {
    const rest = this.rest;
    if (!rest) throw new Error('Discord bot is not running');
    const channelId = this.deps.isPairedUser(chatId) ? await beforeSending(rest.openDm(chatId, message.signal)) : chatId;
    if (!this.rest) throw new Error('Discord bot is not running');
    await this.post(channelId, message, { markdown: true });
  }

  private async post(channelId: string, message: SocketBotOutgoing, options: { markdown?: boolean } = {}): Promise<void> {
    const rest = this.rest;
    if (!rest) {
      this.deps.onLog('[discord] send skipped — not connected');
      return;
    }
    const { files, links } = await this.readFiles(message);
    const text = textWithLinks(message.text, links);
    const pieces = options.markdown ? discordMessages(text) : [text.slice(0, DISCORD_MESSAGE_MAX)];
    const components = this.lineButtons(message.buttons ?? []);
    await sendPieces(pieces.length > 0 ? pieces : [''], async (content, index) => {
      const last = index === pieces.length - 1 || pieces.length === 0;
      const payload = {
        ...(content ? { content } : {}),
        ...(index === 0 && message.replyTo ? { message_reference: { message_id: message.replyTo, fail_if_not_exists: false as const } } : {}),
        ...(last && components.length ? { components } : {}),
      };
      message.signal?.throwIfAborted();
      if (last && files.length > 0) {
        try {
          await rest.sendFiles(channelId, payload, files, message.signal);
          for (const file of files) this.deps.onLog(`[discord] sent ${file.name} to ${channelId}`);
        } catch (err: unknown) {
          const wordless = !content && components.length === 0 && !files.some((file) => file.link);
          if (message.required || wordless || !(err instanceof DiscordApiError)) throw err;
          this.deps.onLog(`[discord] files not sent: ${err.message}`);
          const { pictures: _pictures, files: _files, ...own } = message;
          await this.post(channelId, {
            ...own, text: textWithLinks(content, [refusedFilesText(files, this.deps.getStrings())]), ...(index > 0 ? { replyTo: undefined } : {}),
          });
        }
      }
      else if (content || payload.components) await rest.sendMessage(channelId, payload, message.signal);
    });
  }

  private lineButtons(buttons: readonly ButtonSpec[]): DiscordActionRow[] {
    return discordButtonRows(buttons.map((button) => ({
      label: button.label,
      customId: buttonData(LINE_BUTTON_PREFIX, this.buttons.registerLine(button.line)),
      ...(button.rowStart ? { rowStart: true } : {}),
    })));
  }

  private readFiles(message: SocketBotOutgoing): Promise<ChatUploads> {
    return readUploadFiles(message, { max: DISCORD_FILES_MAX, maxBytes: DISCORD_FILE_MAX_BYTES }, this.deps.onLog, '[discord]');
  }
}
