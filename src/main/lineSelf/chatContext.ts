import type { AgentChatLine, AgentReplyContext } from '../../shared/types';
import { CHAT_CONTEXT_LIMITS, chatContextLines, type ChatTalkEntry } from '../botChat/chatContextWindow';
import { asksAboutTheChat } from '../botChat/chatRecap';
import type { BotAgentContext } from '../botChat/types';
import { targetMessage } from '../line/lineSendReply';
import type { LineReader } from '../line/reader';
import { STICKER_CONTENT, type ParsedMessage } from '../line/schema';
import { LINE_SELF_REPLY_PREFIX, isYobiReply } from './text';

export interface LineSelfContextRequest {
  lineChatId: string;
  userId: string;
  sentAt: number;
  replyToId?: string;
  fromQuotedLink?: boolean;
  privateChat: boolean;
  sharedGroup: boolean;
  ownName: string;
}

const MESSAGE_TABLE = '_message';
const ROW_SLACK = 4;
const RECAP_ROWS = 500;

const MEDIA_BY_TYPE: Readonly<Record<string, string>> = {
  image: 'photo',
  video: 'video',
  audio: 'audio file',
  file: 'file',
  sticker: 'sticker',
  location: 'location',
};
const UNDECRYPTABLE = 'encrypted message';

function wordsOf(message: ParsedMessage): string {
  const content = (message.content ?? '').trim();
  return message.type === 'sticker' && content === STICKER_CONTENT ? '' : content;
}

function senderName(message: ParsedMessage, ownName: string): string {
  if (message.from_me) return ownName;
  const name = message.sender ?? '';
  return name && name !== message.sender_id ? name : '';
}

function talkText(message: ParsedMessage): string {
  if (message.type === 'event' || message.type === 'unsent' || message.undecryptable) return '';
  const content = wordsOf(message);
  if (isYobiReply(content)) return '';
  const media = MEDIA_BY_TYPE[message.type];
  const words = message.type === 'file' ? message.filename ?? content : content;
  const text = words.slice(0, CHAT_CONTEXT_LIMITS.lineTextMax);
  if (!media) return message.type === 'call' ? '' : text;
  return `[${media}]${text ? ` ${text}` : ''}`;
}

function quotedMessage(reader: LineReader, request: LineSelfContextRequest): AgentReplyContext | undefined {
  if (!request.replyToId || request.fromQuotedLink) return undefined;
  let message: ParsedMessage;
  try {
    message = targetMessage(reader, request.lineChatId, request.replyToId, 'reply_to', 'replied to').message;
  } catch {
    return undefined;
  }
  const content = message.content ?? '';
  const self = message.from_me === true && isYobiReply(content);
  const text = self
    ? content.trimStart().slice(LINE_SELF_REPLY_PREFIX.length).trim()
    : wordsOf(message);
  const media = message.undecryptable ? UNDECRYPTABLE : MEDIA_BY_TYPE[message.type];
  const shown = message.type === 'file' && !text ? message.filename ?? '' : text;
  if (!shown && !media) return undefined;
  const asker = self ? request.privateChat : message.sender_id === request.userId;
  return {
    from: self ? '' : senderName(message, request.ownName),
    text: shown,
    ...(self ? { self: true } : {}),
    ...(asker ? { asker: true as const } : {}),
    ...(media ? { media } : {}),
  };
}

function rowsBetween(reader: LineReader, chatId: string, range: { afterMs?: number; beforeMs: number }, limit: number): Array<{ row: Record<string, unknown>; atMs: number }> {
  const access = reader.access();
  const after = range.afterMs === undefined ? '' : ' AND _createdTime > ?';
  const rows = access.all(
    `SELECT * FROM ${MESSAGE_TABLE} WHERE _chatId = ? AND _createdTime < ?${after} ORDER BY _createdTime DESC, length(_id) DESC, _id DESC LIMIT ?`,
    [chatId, range.beforeMs, ...(range.afterMs === undefined ? [] : [range.afterMs]), limit],
  );
  return rows.reverse().map((row) => ({ row, atMs: Number(row._createdTime) || 0 }));
}

function talkEntries(reader: LineReader, rows: ReadonlyArray<{ row: Record<string, unknown>; atMs: number }>, ownName: string): ChatTalkEntry[] {
  const parse = reader.access().parser();
  return rows.flatMap(({ row, atMs }) => {
    const message = parse(row);
    const text = talkText(message);
    if (!text || !message.id) return [];
    return [{ id: message.id, atMs, from: senderName(message, ownName), text, ...(message.sender_id ? { fromId: message.sender_id } : {}) }];
  });
}

function groupTalk(reader: LineReader, request: LineSelfContextRequest, recap: boolean): AgentChatLine[] {
  const limits = CHAT_CONTEXT_LIMITS;
  const chatId = request.lineChatId;
  const repliedId = request.replyToId && !request.fromQuotedLink ? request.replyToId : undefined;
  const replied = repliedId
    ? reader.access().get(`SELECT * FROM ${MESSAGE_TABLE} WHERE _id = ? AND _chatId = ?`, [repliedId, chatId])
    : undefined;
  const repliedMs = Number(replied?._createdTime) || 0;
  let rows: Array<{ row: Record<string, unknown>; atMs: number }>;
  if (replied && repliedMs > 0 && repliedMs < request.sentAt) {
    const before = (recap ? limits.recapBeforeReplied : limits.beforeReplied) * ROW_SLACK;
    const after = recap ? RECAP_ROWS : limits.afterReplied * ROW_SLACK;
    rows = [
      ...rowsBetween(reader, chatId, { beforeMs: repliedMs }, before),
      { row: replied, atMs: repliedMs },
      ...rowsBetween(reader, chatId, { afterMs: repliedMs, beforeMs: request.sentAt }, after),
    ];
  } else {
    const window = recap ? limits.recapWindowMs : limits.unrepliedWindowMs;
    rows = rowsBetween(reader, chatId, { afterMs: request.sentAt - window - 1, beforeMs: request.sentAt }, recap ? RECAP_ROWS : limits.unrepliedLines * ROW_SLACK);
  }
  return chatContextLines(talkEntries(reader, rows, request.ownName), {
    atMs: request.sentAt,
    askerId: request.userId,
    ...(replied ? { repliedId: String(replied._id) } : {}),
    ...(recap ? { recap: true } : {}),
  });
}

export function lineSelfChatContext(reader: LineReader, request: LineSelfContextRequest, input: string): BotAgentContext {
  const replyTo = quotedMessage(reader, request);
  const recap = request.sharedGroup && asksAboutTheChat(input);
  const recentChat = request.sharedGroup ? groupTalk(reader, request, recap) : [];
  return {
    ...(replyTo ? { replyTo } : {}),
    ...(recentChat.length > 0 ? { recentChat } : {}),
    ...(recap ? { chatRecap: true as const } : {}),
  };
}
