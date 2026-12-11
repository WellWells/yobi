import type { BotSendExtras } from '../flow/types';
import { extractResponseSection } from './formatter';
import { telegramMessageChunks } from './longMessage';
import { COMPACT_CHUNK_CHARS, renderCompactChunk, replyMarkupFor, type TelegramMessagingContext } from './messaging';

export async function editProactiveText(
  mctx: TelegramMessagingContext,
  chatId: number,
  messageId: number,
  text: string,
  extras?: BotSendExtras,
): Promise<void> {
  const bot = mctx.getBot();
  if (!bot || !mctx.isPollerActive()) throw new Error('Telegram bot is not running');
  const chunks = telegramMessageChunks(extractResponseSection(text, mctx.getStrings()).trim(), COMPACT_CHUNK_CHARS, 1);
  const body = chunks?.length === 1 ? renderCompactChunk(chunks[0]) : '';
  if (!body) throw new Error('The text does not fit in one message');
  await bot.api.editMessageText(chatId, messageId, body, {
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    ...replyMarkupFor(chatId, extras),
  });
}
