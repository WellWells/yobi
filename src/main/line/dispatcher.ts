import { t } from '../i18n';
import { BotChatRouter } from '../botChat/router';
import type { BotChatOutput, BotChatRouterDeps } from '../botChat/types';
import type { BotBuiltinRunResult } from '../botBuiltinCommands';
import { formatLineReply, verbatimLineText } from './format';
import { clientUntil, type LineClient } from './client';
import { LINE_GROUPS_COMMAND, LINE_INVITE_COMMAND, LINE_USERS_COMMAND } from './commands';
import type { LineChatEvent, LinePostbackEvent, LineTextEvent } from './events';
import { respond, safePush } from './messaging';
import { pushPageForward } from './pageForward';
import { answerBeforeList } from '../botChat/videoList';
import { pushPlaceCard, pushPlacePhotos } from './placeCard';
import { imageMime } from '../botChat/imageDelivery';
import { pushVideoList } from './videoList';
import { LineImageIntake } from './imageIntake';
import { hasImageRelay, imageRelayId, sendImageRelay } from './imageRelay';

type RouterOwnedDeps = 'platform' | 'output' | 'ownerCommands';

export interface LineDispatcherDeps extends Omit<BotChatRouterDeps<LineTextEvent>, RouterOwnedDeps> {
  getClient: () => LineClient | null;
  onGroupsCommand?: (event: LineTextEvent) => Promise<void>;
  onUsersCommand?: (event: LineTextEvent) => Promise<void>;
  onInviteCommand?: (event: LineTextEvent) => Promise<void>;
}

async function relayPictures(
  source: string, result: BotBuiltinRunResult, onLog: (message: string) => void, signal: AbortSignal | undefined,
): Promise<boolean> {
  const pictures = [...new Set([...(result.files ?? []), ...(result.documents ?? [])])].filter((file) => imageMime(file));
  if (pictures.length === 0 || !hasImageRelay(source)) return false;
  try {
    await sendImageRelay(source, pictures, undefined, signal);
    return true;
  } catch (err: unknown) {
    onLog(`[line] picture files not sent: ${String(err)}`);
    return false;
  }
}

function lineOutput(deps: Pick<LineDispatcherDeps, 'getClient' | 'getStrings' | 'onLog'>): BotChatOutput<LineTextEvent> {
  const output: BotChatOutput<LineTextEvent> = {
    reply: (event, text, signal) => respond(clientUntil(deps.getClient(), signal), event, text, deps.onLog),
    push: async (event, text, signal) => {
      await safePush(clientUntil(deps.getClient(), signal), event.chatId, text, deps.onLog);
    },
    pushResult: async (event, result: BotBuiltinRunResult, signal) => {
      const s = deps.getStrings();
      const client = (): LineClient | null => clientUntil(deps.getClient(), signal);
      if (result.ok && result.videoList) {
        const before = answerBeforeList(result);
        if (before) await output.pushResult(event, before, signal);
        await pushVideoList(client(), event.chatId, result.videoList, deps.onLog);
        return true;
      }
      if (result.ok && result.pageForward) {
        await pushPageForward(client(), event.chatId, result.pageForward, s, deps.onLog);
        return true;
      }
      if (result.ok && result.placeCard) {
        await pushPlaceCard(client(), event.chatId, result.placeCard, s, deps.onLog);
        return true;
      }
      if (result.ok && result.verbatim) {
        const verbatim = verbatimLineText(result.text);
        return verbatim !== null && safePush(client(), event.chatId, verbatim, deps.onLog);
      }
      const text = result.ok
        ? formatLineReply(result.text, t(s, 'bot.chat.emptyResponse'))
        : `${t(s, 'bot.chat.runFailed', { provider: result.providerLabel })}\n${result.text}`;
      const photos = result.ok ? await pushPlacePhotos(client(), event.chatId, result.pictureUrls ?? [], deps.onLog) : 0;
      const went = photos > 0 || (result.ok && await relayPictures(event.chatId, result, deps.onLog, signal));
      const pictures = result.ok && !went && result.files?.length ? `\n\n${t(s, 'line.msg.picturesOnComputer', { count: String(result.files.length) })}` : '';
      const sent = await safePush(client(), event.chatId, `${text}${pictures}`, deps.onLog);
      return sent || !result.awaitingAnswer;
    },
    displayName: async (event) => {
      const client = deps.getClient();
      return event.chatKind === 'user'
        ? client?.getDisplayName(event.userId)
        : client?.getMemberName(event.chatKind, event.chatId, event.userId);
    },
    groupName: async (chatId, chatKind) => (chatKind === 'group' ? deps.getClient()?.getGroupName(chatId) : undefined),
  };
  return output;
}

export class LineDispatcher extends BotChatRouter<LineTextEvent> {
  private readonly intake: LineImageIntake;

  constructor(deps: LineDispatcherDeps) {
    const { getClient: _client, onGroupsCommand, onUsersCommand, onInviteCommand, ...routerDeps } = deps;
    const intake = new LineImageIntake(deps,
      (chat) => hasImageRelay(chat) ? imageRelayId(chat) : null,
      (chat, files, signal) => sendImageRelay(chat, files, 'original', signal));
    super({
      ...routerDeps,
      platform: 'line',
      output: { ...lineOutput(deps), sendImage: (event, message) => intake.record(event, message) },
      ownerCommands: {
        [LINE_GROUPS_COMMAND]: onGroupsCommand,
        [LINE_USERS_COMMAND]: onUsersCommand,
        [LINE_INVITE_COMMAND]: onInviteCommand,
      },
    });
    this.intake = intake;
  }

  clearImages(): void {
    this.images.clear();
    this.intake.clear();
  }

  override async dispatch(events: LineTextEvent[]): Promise<void> {
    const received = { sentAt: Date.now() };
    for (const event of this.stopsFirst(events)) {
      await this.intake.route(event, this.images, async (prepared) => {
        await super.dispatch([prepared], received);
        await this.intake.reply(prepared);
      });
    }
  }

  async dispatchChatEvents(events: LineChatEvent[]): Promise<void> {
    for (const event of events) {
      if (event.type === 'leave') this.groupLeft(event.chatId, event.chatKind);
      else await this.groupJoined(event.chatId, event.chatKind);
    }
  }

  dispatchFlowButton(event: LinePostbackEvent, line: string): Promise<void> {
    const { userId, chatId, chatKind, replyToken } = event;
    return this.dispatchButtonLine({ userId, chatId, chatKind, ...(replyToken ? { replyToken } : {}), text: line, mentionsBot: true });
  }
}
