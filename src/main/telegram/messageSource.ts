/**
 * The Telegram groups the bot is in as a source for flows' message triggers: every new message of a
 * group some flow hears (not edits), after the blocked-person and pending-group refusals, whether or
 * not the bot answers in groups. A bot's own messages never reach it, so a flow sending to a group
 * it hears does not run itself again. The bot sees every message only with privacy mode off or as
 * a group admin; otherwise Telegram gives it commands and mentions alone.
 * Pictures and files are fetched by the hub only for a flow that reads them: ≤ 20 MB (the Bot API's
 * own limit), never a program, into the bots' temp folder under a name Yobi makes.
 */
import type { Api, Context } from 'grammy';
import type { Message } from 'grammy/types';
import { BOT_MEDIA_MAX_BYTES } from '../botChat/attachmentPlan';
import { isRunnableName } from '../executableFiles';
import { deliverChatMessage, heardChats, type IncomingChatMessage } from '../flow/messageTriggers';
import { downloadTelegramFile } from './fileDownload';
import { extractMediaItem, fallbackExtFor } from './mediaIntake';

/** What a message is when it is not only words, for the run's `{{message}}` lines. */
function kindOf(msg: Message): string | undefined {
  if (msg.photo) return 'photo';
  if (msg.video || msg.video_note || msg.animation) return 'video';
  if (msg.voice) return 'voice';
  if (msg.audio) return 'audio';
  if (msg.document) return 'file';
  if (msg.sticker) return 'sticker';
  if (msg.location || msg.venue) return 'location';
  if (msg.poll) return 'poll';
  if (msg.contact) return 'contact';
  return undefined;
}

function senderName(msg: Message): string {
  const from = msg.from;
  if (!from) return msg.sender_chat?.title ?? '';
  return [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || String(from.id);
}

/** One group message as a message for the triggers; null for what is not a group message someone wrote. */
export function telegramIncomingMessage(
  msg: Message,
  fetch: (fileId: string, fileName: string | undefined, fallbackExt: string) => Promise<string | null>,
): IncomingChatMessage | null {
  const chat = msg.chat;
  if (chat.type !== 'group' && chat.type !== 'supergroup') return null;
  if (msg.new_chat_members || msg.left_chat_member || msg.new_chat_title || msg.pinned_message) return null;
  const kind = kindOf(msg);
  const text = msg.text ?? msg.caption ?? '';
  if (!text && !kind) return null;
  const item = extractMediaItem(msg);
  const fetchable = item
    && (item.sizeBytes ?? 0) <= BOT_MEDIA_MAX_BYTES
    && !(item.fileName && isRunnableName(item.fileName));
  return {
    platform: 'telegram',
    chatId: String(chat.id),
    chatName: chat.title,
    from: senderName(msg),
    text: text || (item?.kind === 'document' ? item.fileName ?? '' : ''),
    ...(kind ? { kind } : {}),
    ...(fetchable ? { fetchFile: () => fetch(item.fileId, item.fileName, fallbackExtFor(item, item.kind === 'photo' || item.kind === 'document' ? 'upload' : 'tools')) } : {}),
  };
}

/** Hands a group message on, when some flow hears Telegram groups at all. */
export function offerTelegramMessage(ctx: Context, token: () => string, onLog: (line: string) => void): void {
  const msg = ctx.message;
  if (!msg || heardChats('telegram').length === 0) return;
  const api: Api = ctx.api;
  const message = telegramIncomingMessage(msg, async (fileId, fileName, fallbackExt) => {
    const key = token();
    if (!key) return null;
    const file = await api.getFile(fileId);
    if (!file.file_path) {
      onLog('[telegram] a heard message\'s file has no file_path — not fetched');
      return null;
    }
    return downloadTelegramFile({ token: key, filePath: file.file_path, ...(fileName ? { originalName: fileName } : {}), fallbackExt });
  });
  if (message) deliverChatMessage(message);
}
