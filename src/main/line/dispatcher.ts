import { t } from '../i18n';
import { BotChatRouter } from '../botChat/router';
import type { BotChatOutput, BotChatRouterDeps } from '../botChat/types';
import type { BotBuiltinRunResult } from '../botBuiltinCommands';
import { formatLineReply, verbatimLineText } from './format';
import type { LineClient } from './client';
import { LINE_GROUPS_COMMAND, LINE_INVITE_COMMAND, LINE_USERS_COMMAND } from './commands';
import type { LineChatEvent, LinePostbackEvent, LineTextEvent } from './events';
import { respond, safePush } from './messaging';
import { pushPageForward } from './pageForward';
import { answerBeforeList } from '../botChat/videoList';
import { pushPlaceCard, pushPlacePhotos } from './placeCard';
import { pushVideoList } from './videoList';

type RouterOwnedDeps = 'platform' | 'output' | 'ownerCommands';

export interface LineDispatcherDeps extends Omit<BotChatRouterDeps<LineTextEvent>, RouterOwnedDeps> {
  getClient: () => LineClient | null;
  onGroupsCommand?: (event: LineTextEvent) => Promise<void>;
  onUsersCommand?: (event: LineTextEvent) => Promise<void>;
  onInviteCommand?: (event: LineTextEvent) => Promise<void>;
}

function lineOutput(deps: Pick<LineDispatcherDeps, 'getClient' | 'getStrings' | 'onLog'>): BotChatOutput<LineTextEvent> {
  const push = (to: string, text: string): Promise<void> => safePush(deps.getClient(), to, text, deps.onLog);
  const output: BotChatOutput<LineTextEvent> = {
    reply: (event, text) => respond(deps.getClient(), event, text, deps.onLog),
    push: (event, text) => push(event.chatId, text),
    pushResult: async (event, result: BotBuiltinRunResult) => {
      const s = deps.getStrings();
      if (result.ok && result.videoList) {
        const before = answerBeforeList(result);
        if (before) await output.pushResult(event, before);
        await pushVideoList(deps.getClient(), event.chatId, result.videoList, deps.onLog);
        return true;
      }
      if (result.ok && result.pageForward) {
        await pushPageForward(deps.getClient(), event.chatId, result.pageForward, s, deps.onLog);
        return true;
      }
      if (result.ok && result.placeCard) {
        await pushPlaceCard(deps.getClient(), event.chatId, result.placeCard, s, deps.onLog);
        return true;
      }
      if (result.ok && result.verbatim) {
        const verbatim = verbatimLineText(result.text);
        if (verbatim === null) return false;
        await push(event.chatId, verbatim);
        return true;
      }
      const text = result.ok
        ? formatLineReply(result.text, t(s, 'bot.chat.emptyResponse'))
        : `${t(s, 'bot.chat.runFailed', { provider: result.providerLabel })}\n${result.text}`;
      const photos = result.ok ? await pushPlacePhotos(deps.getClient(), event.chatId, result.pictureUrls ?? [], deps.onLog) : 0;
      const pictures = result.ok && photos === 0 && result.files?.length ? `\n\n${t(s, 'line.msg.picturesOnComputer', { count: String(result.files.length) })}` : '';
      await push(event.chatId, `${text}${pictures}`);
      return true;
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
  constructor(deps: LineDispatcherDeps) {
    const { getClient: _client, onGroupsCommand, onUsersCommand, onInviteCommand, ...routerDeps } = deps;
    super({
      ...routerDeps,
      platform: 'line',
      output: lineOutput(deps),
      ownerCommands: {
        [LINE_GROUPS_COMMAND]: onGroupsCommand,
        [LINE_USERS_COMMAND]: onUsersCommand,
        [LINE_INVITE_COMMAND]: onInviteCommand,
      },
    });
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
