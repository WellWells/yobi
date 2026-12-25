import { InputFile, type Bot } from 'grammy';
import type { TelegramReplyTarget } from '../../shared/types';
import { getLangCache, t } from '../i18n';
import { getErrorMessage } from './errors';
import {
  escapeTelegramHtml, extractResponseSection, formatResponseForTelegramHtml, TELEGRAM_ENTITY_BUDGET,
  TELEGRAM_ENTITY_MAX, telegramEntityCost, telegramEntityCount, telegramHtmlFits, telegramVisibleLength,
  truncateText,
} from './formatter';
import { telegramMessageChunks } from './longMessage';
import { TELEGRAM_MESSAGE_MAX } from '../../shared/botMessageLimits';
import { unfoldExpandableQuotes } from '../../shared/expandableQuote';
import type { AgentAskShown } from '../botBuiltinCommands';
import { sendPieces } from '../botChat/partlySent';
import { flowButtonKeyboard } from './flowButtons';
import type { BotSendExtras } from '../flow/types';
import type { TelegramContext } from './commandHandlers';
import { type WebpDecoder } from './webpPhoto';

export const TELEGRAM_MSG_LIMIT = TELEGRAM_MESSAGE_MAX;
export const COMPACT_CHUNK_CHARS = 3000;
export const COMPACT_MAX_MESSAGES = 3;

export interface TelegramMessagingContext {
  getBot: () => Pick<Bot<TelegramContext>, 'api' | 'token'> | null;
  getStrings: () => Record<string, string>;
  onLog: (message: string) => void;
  isPollerActive: () => boolean;
  onAgentAskShown?: (target: TelegramReplyTarget, shown: AgentAskShown) => void;
  pendingAgentAskRunId?: (chatId: number, userId: number) => string | null;
  webpToJpeg?: WebpDecoder;
  signal?: AbortSignal;
}

export type TelegramInlineKeyboard = {
  inline_keyboard: Array<Array<{ text: string; callback_data: string }>>;
};

export async function safeSendMessage(
  mctx: Pick<TelegramMessagingContext, 'getBot' | 'onLog'>,
  chatId: number,
  text: string,
  replyToMessageId?: number,
  replyMarkup?: TelegramInlineKeyboard,
): Promise<void> {
  const bot = mctx.getBot();
  if (!bot) return;
  try {
    await bot.api.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      ...quoteOf(replyToMessageId),
      reply_markup: replyMarkup,
      link_preview_options: { is_disabled: true },
    });
  } catch (err: unknown) {
    mctx.onLog(`[telegram] failed to send message: ${getErrorMessage(err)}`);
  }
}

export function replyMarkupFor(chatId: number, extras?: BotSendExtras): { reply_markup?: ReturnType<typeof flowButtonKeyboard> } {
  const buttons = extras?.buttons;
  if (!buttons || buttons.items.length === 0) return {};
  return { reply_markup: flowButtonKeyboard(buttons.items, { flowId: buttons.flowId, chatId, userId: buttons.userId }) };
}

export type ReplyQuote = { reply_parameters?: { message_id: number; allow_sending_without_reply: true } };

export function quoteOf(replyTo: number | undefined): ReplyQuote {
  return replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {};
}

export async function sendProactive(
  mctx: TelegramMessagingContext,
  chatId: number,
  text: string,
  extras?: BotSendExtras,
): Promise<void> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) {
    throw new Error('Telegram bot is not running');
  }
  try {
    const s = mctx.getStrings();
    const responseSection = (extras?.whole ? text : extractResponseSection(text, s)).trim();
    const buttons = replyMarkupFor(chatId, extras);
    const quote = quoteOf(extras?.replyTo);
    const chunks = telegramMessageChunks(responseSection, COMPACT_CHUNK_CHARS, COMPACT_MAX_MESSAGES);
    if (!chunks) {
      await bot.api.sendDocument(chatId, new InputFile(Buffer.from(unfoldExpandableQuotes(responseSection), 'utf8'), 'output.md'), {
        caption: t(getLangCache(), 'telegram.flowOutputTooLong', {}),
        ...buttons,
        ...quote,
      });
      return;
    }
    const fallbackBody = `<i>${escapeTelegramHtml(t(s, 'telegram.msg.emptyResponse'))}</i>`;
    const bodies = chunks.length > 0 ? chunks.map(renderCompactChunk) : [fallbackBody];
    await sendPieces(bodies, async (body, index) => {
      await bot.api.sendMessage(chatId, body || fallbackBody, {
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...(index === bodies.length - 1 ? buttons : {}),
        ...(index === 0 ? quote : {}),
      });
    });
  } catch (err: unknown) {
    mctx.onLog(`[telegram] sendProactive failed for chat ${chatId}: ${String(err)}`);
    throw err;
  }
}

export function renderCompactChunk(chunk: string): string {
  let source = chunk;
  let html = formatResponseForTelegramHtml(source);
  while (!telegramHtmlFits(html, TELEGRAM_MSG_LIMIT) && source.length > 32) {
    const ratio = Math.min(
      TELEGRAM_MSG_LIMIT / telegramVisibleLength(html),
      TELEGRAM_ENTITY_BUDGET / telegramEntityCost(html),
      TELEGRAM_ENTITY_MAX / telegramEntityCount(html),
    );
    source = truncateText(source, Math.max(32, Math.floor(source.length * ratio) - 16));
    html = formatResponseForTelegramHtml(source);
  }
  return html;
}
