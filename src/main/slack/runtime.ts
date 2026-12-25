import type { SocketBotAccountInfo } from '../../shared/types';
import { t } from '../i18n';
import { botChatKey, withAnswerFiles } from '../botBuiltinCommands';
import type { BotBuiltinRunResult } from '../botBuiltinCommands';
import { SocketBotRuntime, type SocketBotOutgoing, type SocketBotRuntimeDeps } from '../botChat/socketRuntime';
import type { BotChatOutput } from '../botChat/types';
import { beforeSending, sendPieces } from '../botChat/partlySent';
import { BotConnectError, connectWithin } from '../botChat/botRetry';
import { remoteSource } from '../botChat/imageAttachments';
import { readUploadFiles, refusedFilesText, textWithLinks, type ChatUploadFile } from '../botChat/files';
import type { BotWebSocketFactory } from '../botChat/webSocket';
import {
  CHOICE_BUTTON_PREFIX,
  LINE_BUTTON_PREFIX,
  buttonData,
  createBotButtonRegistry,
  parseButtonData,
} from '../botChat/buttons';
import { pageAnalyzeChoice, pageForwardForChat } from '../botChat/pageForward';
import { placeCardChoices } from '../botChat/placeCard';
import { answerBeforeList, videoListChoices } from '../botChat/videoList';
import { slackVerbatimBlock } from '../../shared/botVerbatim';
import { unfoldExpandableQuotes } from '../../shared/expandableQuote';
import { SLACK_AUTH_ERRORS, SlackApiError, createSlackApi, type SlackApi, type SlackBlock, type SlackButton } from './api';
import { SlackSocketMode } from './socketMode';
import {
  isSlackDm,
  slackImageCommand,
  parseSlackButtonPress,
  parseSlackEvent,
  slackPressEvent,
  type SlackButtonPress,
  type SlackTextEvent,
} from './events';
import {
  SLACK_BUTTONS_MAX,
  SLACK_FILES_MAX,
  SLACK_FILE_MAX_BYTES,
  SLACK_LABEL_MAX,
  SLACK_MESSAGE_MAX,
  escapeSlack,
  slackMessages,
} from './format';

const READY_TIMEOUT_MS = 20_000;

export interface SlackRuntimeDeps extends SocketBotRuntimeDeps<SlackTextEvent> {
  socketFactory?: BotWebSocketFactory;
  createApi?: (botToken: string, appToken: string, stopped: AbortSignal) => SlackApi;
}

type ButtonSpec = NonNullable<SocketBotOutgoing['buttons']>[number];

function within(signal: AbortSignal | undefined): Pick<SocketBotOutgoing, 'signal'> {
  return signal ? { signal } : {};
}

function truncateLabel(label: string): string {
  const chars = [...label.trim()];
  return chars.length <= SLACK_LABEL_MAX ? chars.join('') : `${chars.slice(0, SLACK_LABEL_MAX - 1).join('')}…`;
}

function slackButton(label: string, actionId: string): SlackButton {
  return { type: 'button', text: { type: 'plain_text', text: truncateLabel(label), emoji: true }, action_id: actionId, value: actionId };
}

function withButtons(text: string, buttons: readonly SlackButton[]): SlackBlock[] {
  return withActions(text ? [{ type: 'section', text: { type: 'mrkdwn', text } }] : [], buttons);
}

function withActions(shown: readonly SlackBlock[], buttons: readonly SlackButton[]): SlackBlock[] {
  const blocks: SlackBlock[] = [...shown];
  if (buttons.length > 0) blocks.push({ type: 'actions', elements: buttons.slice(0, SLACK_BUTTONS_MAX) });
  return blocks;
}

export class SlackRuntime extends SocketBotRuntime<SlackTextEvent> {
  private api: SlackApi | null = null;
  private socket: SlackSocketMode | null = null;
  private botUserId = '';
  private readonly buttons = createBotButtonRegistry();
  private readonly channelNames = new Map<string, string>();

  constructor(private readonly slackDeps: SlackRuntimeDeps) {
    super('slack', slackDeps);
  }

  protected output(): BotChatOutput<SlackTextEvent> {
    return {
      reply: (event, text, signal) => this.post(event.channel, { text, ...within(signal) }, { threadTs: event.threadTs }),
      push: (event, text, signal) => this.post(event.channel, { text, ...within(signal) }, { threadTs: event.threadTs }),
      pushResult: (event, result, signal) => this.pushResult(event, result, signal),
      commandNote: () => t(this.deps.getStrings(), 'bot.slack.spaceBeforeSlash'),
      displayName: async (event) => this.api?.userName(event.userId).catch(() => undefined),
      groupName: (chatId) => this.channelName(chatId),
      replyRef: (event) => event.threadTs,
      sendImage: (event, message) => this.post(event.channel, { ...message, imageCompression: 'original', required: true }, { threadTs: event.threadTs }),
    };
  }

  protected async connect(secrets: Record<string, string>): Promise<SocketBotAccountInfo> {
    const s = this.deps.getStrings();
    const { botToken = '', appToken = '' } = secrets;
    const stopped = this.connectionSignal;
    const api = this.slackDeps.createApi?.(botToken, appToken, stopped) ?? createSlackApi(botToken, appToken, undefined, stopped);
    let me;
    try {
      me = await connectWithin(api.authTest());
    } catch (err: unknown) {
      if (err instanceof SlackApiError && SLACK_AUTH_ERRORS.has(err.code)) throw new BotConnectError(t(s, 'bot.slack.tokenInvalid'), { fatal: true });
      throw err;
    }
    this.api = api;
    this.botUserId = me.userId;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new BotConnectError(t(s, 'bot.socket.connectTimeout'))), READY_TIMEOUT_MS);
      const socket = new SlackSocketMode({
        openUrl: () => api.openConnection(),
        isFatal: (err) => err instanceof SlackApiError && SLACK_AUTH_ERRORS.has(err.code),
        onConnected: () => {
          clearTimeout(timer);
          resolve();
        },
        onFatal: () => {
          clearTimeout(timer);
          const message = t(s, 'bot.slack.appTokenInvalid');
          if (this.socket === socket) this.fail(message);
          reject(new BotConnectError(message, { fatal: true }));
        },
        onEnvelope: (envelope) => {
          if (envelope.type === 'events_api') this.onEvent(envelope.payload, envelope.retried);
          else if (envelope.type === 'slash_commands' && !envelope.retried) {
            const event = slackImageCommand(envelope.payload);
            if (event) this.dispatch(event);
          } else if (envelope.type === 'interactive') void this.onInteraction(envelope.payload);
        },
        onLog: this.deps.onLog,
        ...(this.slackDeps.socketFactory ? { socketFactory: this.slackDeps.socketFactory } : {}),
      });
      this.socket = socket;
      socket.start();
    });
    return { id: me.userId, name: me.botName, ...(me.team ? { workspace: me.team } : {}) };
  }

  protected async disconnect(): Promise<void> {
    this.socket?.stop();
    this.socket = null;
    this.api = null;
    this.botUserId = '';
    this.buttons.clear();
    this.channelNames.clear();
  }

  private onEvent(payload: unknown, retried: boolean): void {
    const event = parseSlackEvent((payload as { event?: unknown } | undefined)?.event, this.botUserId, retried);
    if (!event) return;
    if (event.imageFiles?.length) {
      event.imageSources = event.imageFiles.map((file) => remoteSource(file, 'slack', () => this.deps.getSecrets().botToken));
      event.imageOnly = !event.text && this.router.expectsImage(event);
    }
    if (!event.text && !event.imageOnly) {
      if (event.hasFiles && event.chatKind === 'user' && this.deps.isPairedUser(event.userId)) {
        void this.post(event.channel, { text: t(this.deps.getStrings(), 'bot.socket.attachmentsUnsupported') });
      }
      if (event.chatKind === 'user') return;
    }
    this.dispatch(event);
  }

  private async onInteraction(payload: unknown): Promise<void> {
    const press = parseSlackButtonPress(payload);
    if (!press || this.deps.isBlocked?.(press.userId)) return;
    const parsed = parseButtonData(press.actionId);
    if (!parsed) return;
    if (parsed.prefix === LINE_BUTTON_PREFIX) {
      const line = this.buttons.lineOf(parsed.token);
      if (!line) {
        await this.post(press.channel, { text: t(this.deps.getStrings(), 'bot.socket.buttonExpired') }, { threadTs: press.threadTs });
        return;
      }
      await this.dispatchButtonLine(slackPressEvent(press, line));
      return;
    }
    if (parsed.prefix === CHOICE_BUTTON_PREFIX && parsed.index !== undefined) await this.pressChoice(press, parsed.token, parsed.index);
  }

  private async pressChoice(press: SlackButtonPress, token: string, index: number): Promise<void> {
    const event = slackPressEvent(press, '');
    const outcome = this.buttons.pressChoice(token, index, botChatKey('slack', event.chatId, event.userId), this.pendingRunId(event));
    const s = this.deps.getStrings();
    if (outcome.kind !== 'answer') {
      await this.post(press.channel, { text: t(s, 'bot.socket.questionGone') }, { threadTs: event.threadTs });
      return;
    }
    if (press.messageTs) {
      const chosen = escapeSlack(t(s, 'bot.socket.chosen', { choice: outcome.text }));
      await this.api?.updateMessage(press.channel, press.messageTs, chosen, [{ type: 'context', elements: [{ type: 'mrkdwn', text: chosen }] }])
        .catch(() => undefined);
    }
    await this.dispatchAnswer(event, outcome);
  }

  private async pushResult(event: SlackTextEvent, result: BotBuiltinRunResult, signal?: AbortSignal): Promise<boolean> {
    if (result.awaitingAnswer && !this.api) return false;
    if (result.awaitingAnswer) this.buttons.retireChoices(botChatKey('slack', event.chatId, event.userId));
    const s = this.deps.getStrings();
    const question = result.ok ? result.question : undefined;
    if (result.ok && result.verbatim) {
      const text = unfoldExpandableQuotes(question?.text ?? result.text);
      if (text.length > SLACK_MESSAGE_MAX) return false;
      await this.sendQuestion(event, text, question?.runId, question?.choices ?? [], { verbatim: true, signal });
      return true;
    }
    if (question && question.choices.length > 0) {
      const [text = ''] = slackMessages(question.text);
      await this.sendQuestion(event, text, question.runId, question.choices, { signal });
      return true;
    }
    if (!result.ok) {
      await this.post(event.channel, { text: `${t(s, 'bot.chat.runFailed', { provider: result.providerLabel })}\n${result.text}`, ...within(signal) }, { threadTs: event.threadTs });
      return true;
    }
    if (result.pageForward) {
      await this.post(event.channel, {
        text: pageForwardForChat(result.pageForward, s),
        pictures: result.pageForward.images,
        buttons: [pageAnalyzeChoice(result.pageForward, s)],
        ...within(signal),
      }, { markdown: true, threadTs: event.threadTs });
      return true;
    }
    if (result.videoList) {
      const before = answerBeforeList(result);
      if (before) await this.pushResult(event, before, signal);
      await this.post(event.channel, {
        text: result.videoList.text, buttons: videoListChoices(result.videoList), ...within(signal),
      }, { markdown: true, threadTs: event.threadTs });
      return true;
    }
    await this.post(event.channel, {
      text: result.text.trim() ? result.text : t(s, 'bot.chat.emptyResponse'),
      ...withAnswerFiles(result),
      ...(result.placeCard ? { buttons: placeCardChoices(result.placeCard, s) } : {}),
      ...within(signal),
    }, { markdown: true, threadTs: event.threadTs });
    return true;
  }

  private async sendQuestion(
    event: SlackTextEvent, text: string, runId: string | undefined, choices: readonly string[],
    { verbatim = false, signal }: { verbatim?: boolean; signal: AbortSignal | undefined },
  ): Promise<void> {
    const api = this.api;
    if (!api) return;
    const usable = runId ? choices.slice(0, SLACK_BUTTONS_MAX) : [];
    const token = runId && usable.length > 0 ? this.buttons.registerChoices(botChatKey('slack', event.chatId, event.userId), runId, usable) : '';
    const buttons = token ? usable.map((choice, index) => slackButton(choice, buttonData(CHOICE_BUTTON_PREFIX, token, index))) : [];
    await api.postMessage({
      channel: event.channel,
      ...(verbatim
        ? { text: escapeSlack(text), mrkdwn: false, blocks: withActions([slackVerbatimBlock(text)], buttons) }
        : { text, ...(buttons.length > 0 ? { blocks: withButtons(text, buttons) } : {}) }),
      ...(event.threadTs ? { thread_ts: event.threadTs } : {}),
    }, signal);
    if (token) this.deps.onAgentAskShown?.(event.chatId, event.userId, { numbered: false });
  }

  private async channelName(channelId: string): Promise<string | undefined> {
    const known = this.channelNames.get(channelId);
    if (known) return known;
    const name = await this.api?.channelName(channelId);
    if (!name) return undefined;
    const shown = `#${name}`;
    this.channelNames.set(channelId, shown);
    return shown;
  }

  async sendToChat(chatId: string, message: SocketBotOutgoing): Promise<void> {
    const api = this.api;
    if (!api) throw new Error('Slack bot is not running');
    const channel = this.deps.isPairedUser(chatId) ? await beforeSending(api.openDm(chatId, message.signal)) : chatId;
    if (!this.api) throw new Error('Slack bot is not running');
    await this.post(channel, message, { markdown: true, ...(message.replyTo && !isSlackDm(channel) ? { threadTs: message.replyTo } : {}) });
  }

  private async post(channel: string, message: SocketBotOutgoing, options: { markdown?: boolean; threadTs?: string | undefined } = {}): Promise<void> {
    const api = this.api;
    if (!api) {
      this.deps.onLog('[slack] send skipped — not connected');
      return;
    }
    const { files, links } = await readUploadFiles(message, { max: SLACK_FILES_MAX, maxBytes: SLACK_FILE_MAX_BYTES }, this.deps.onLog, '[slack]');
    const body = textWithLinks(message.text, links);
    const pieces = options.markdown ? slackMessages(body) : [escapeSlack(body.slice(0, SLACK_MESSAGE_MAX))];
    const buttons = this.lineButtons(message.buttons ?? []);
    const thread = options.threadTs ? { thread_ts: options.threadTs } : {};
    await sendPieces(pieces, async (text, index) => {
      message.signal?.throwIfAborted();
      const last = index === pieces.length - 1;
      await api.postMessage({
        channel,
        text,
        ...(last && buttons.length > 0 ? { blocks: withButtons(text, buttons) } : {}),
        ...thread,
      }, message.signal);
    });
    if (pieces.length === 0 && buttons.length > 0) {
      await api.postMessage({ channel, text: ' ', blocks: withButtons('', buttons), ...thread }, message.signal);
    }
    const refused: ChatUploadFile[] = [];
    for (const file of files) {
      message.signal?.throwIfAborted();
      try {
        await api.uploadFile(channel, file, undefined, options.threadTs, message.signal);
        this.deps.onLog(`[slack] sent ${file.name} to ${channel}`);
      } catch (err: unknown) {
        this.deps.onLog(`[slack] could not upload ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
        if (message.required || !body.trim()) throw err;
        refused.push(file);
      }
    }
    if (refused.length > 0) await api.postMessage({ channel, text: escapeSlack(refusedFilesText(refused, this.deps.getStrings())), ...thread }, message.signal);
  }

  private lineButtons(buttons: readonly ButtonSpec[]): SlackButton[] {
    return buttons.map((button) => slackButton(button.label, buttonData(LINE_BUTTON_PREFIX, this.buttons.registerLine(button.line))));
  }
}
