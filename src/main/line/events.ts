import { isImageFile } from '../../shared/imageTools';
import type { webhook } from '@line/bot-sdk';
import type { BotChatEvent, BotChatKind } from '../botChat/types';

export type LineChatKind = BotChatKind;

export interface LineTextEvent extends BotChatEvent {
  lineImageId?: string;
  lineImageSize?: number;
  lineImageSet?: { id: string; index: number; total: number };
  quotedImageId?: string;
  replyToken?: string;
}

export function parseTextEvents(body: webhook.CallbackRequest): LineTextEvent[] {
  const out: LineTextEvent[] = [];
  for (const event of body.events ?? []) {
    if (event.type !== 'message') continue;
    const message = event.message;
    if (message.type === 'image' || (message.type === 'file' && isImageFile(message.fileName))) {
      const where = senderOf(event.source);
      if (message.type === 'image' && message.contentProvider?.type !== 'line') continue;
      const set = message.type === 'image' ? message.imageSet : undefined;
      if (where && message.id && event.replyToken) out.push({
        ...where, replyToken: event.replyToken, text: '', mentionsBot: false, imageOnly: true,
        lineImageId: message.id,
        ...(message.type === 'file' ? { lineImageSize: message.fileSize } : {}),
        ...(set?.id && set.index && set.total ? { lineImageSet: { id: set.id, index: set.index, total: set.total } } : {}),
        ...(event.timestamp ? { sentAt: event.timestamp } : {}),
        ...(event.deliveryContext?.isRedelivery ? { redelivered: true as const } : {}),
      });
      continue;
    }
    if (message.type !== 'text') continue;
    const where = senderOf(event.source);
    if (!where) continue;

    const { text, mentionsBot } = stripBotMentions(message.text, message.mention);
    out.push({
      ...where,
      replyToken: event.replyToken,
      text,
      mentionsBot,
      ...(message.quotedMessageId ? { quotedImageId: message.quotedMessageId } : {}),
      ...(Number.isFinite(event.timestamp) && event.timestamp > 0 ? { sentAt: event.timestamp } : {}),
      ...(event.deliveryContext?.isRedelivery === true ? { redelivered: true as const } : {}),
    });
  }
  return out;
}

function senderOf(source: webhook.Source | undefined): { userId: string; chatId: string; chatKind: LineChatKind } | null {
  const userId = source?.userId?.trim();
  if (!source || !userId) return null;
  let chatId = '';
  if (source.type === 'user') chatId = userId;
  else if (source.type === 'group') chatId = source.groupId;
  else if (source.type === 'room') chatId = source.roomId;
  return chatId ? { userId, chatId, chatKind: source.type } : null;
}

export interface LinePostbackEvent {
  userId: string;
  chatId: string;
  chatKind: LineChatKind;
  replyToken?: string;
  data: string;
}

export function parsePostbackEvents(body: webhook.CallbackRequest): LinePostbackEvent[] {
  const out: LinePostbackEvent[] = [];
  for (const event of body.events ?? []) {
    if (event.type !== 'postback') continue;
    const data = event.postback?.data;
    const where = senderOf(event.source);
    if (typeof data !== 'string' || !data || !where) continue;
    out.push({ ...where, ...(event.replyToken ? { replyToken: event.replyToken } : {}), data });
  }
  return out;
}

export interface LineChatEvent {
  type: 'join' | 'leave';
  chatId: string;
  chatKind: 'group' | 'room';
}

export function parseChatEvents(body: webhook.CallbackRequest): LineChatEvent[] {
  const out: LineChatEvent[] = [];
  for (const event of body.events ?? []) {
    if (event.type !== 'join' && event.type !== 'leave') continue;
    const source = event.source;
    if (source?.type === 'group' && source.groupId) out.push({ type: event.type, chatId: source.groupId, chatKind: 'group' });
    else if (source?.type === 'room' && source.roomId) out.push({ type: event.type, chatId: source.roomId, chatKind: 'room' });
  }
  return out;
}

export function stripBotMentions(
  rawText: string,
  mention?: webhook.Mention,
): { text: string; mentionsBot: boolean } {
  const selfMentions = (mention?.mentionees ?? [])
    .filter((m): m is webhook.UserMentionee => m.type === 'user' && (m as webhook.UserMentionee).isSelf === true)
    .filter((m) => Number.isInteger(m.index) && Number.isInteger(m.length) && m.index >= 0 && m.length > 0);
  if (selfMentions.length === 0) return { text: rawText.trim(), mentionsBot: false };

  const ranges = selfMentions
    .map((m) => resolveMentionRange(rawText, m.index, m.length))
    .filter((range): range is { start: number; end: number } => range !== null)
    .sort((a, b) => b.start - a.start);

  let text = rawText;
  for (const range of ranges) {
    text = text.slice(0, range.start) + text.slice(range.end);
  }
  return { text: text.trim(), mentionsBot: true };
}

function resolveMentionRange(text: string, index: number, length: number): { start: number; end: number } | null {
  if (text.charAt(index) === '@') return { start: index, end: index + length };
  const start = codePointsToUtf16(text, index);
  const end = codePointsToUtf16(text, index + length);
  if (start !== null && end !== null && text.charAt(start) === '@') return { start, end };
  return null;
}

function codePointsToUtf16(text: string, codePoints: number): number | null {
  let units = 0;
  let remaining = codePoints;
  for (const ch of text) {
    if (remaining === 0) return units;
    units += ch.length;
    remaining -= 1;
  }
  return remaining === 0 ? units : null;
}
