import type { ReaderAccess } from '../../line/reader';
import { foldString, searchTerms } from '../../line/lineSearchSql';
import { DEFAULT_UNREAD_CHATS, readUnread } from '../../line/lineUnread';
import { MAX_LIMIT, type ParsedMessage } from '../../line/schema';
import { messageTs, pickUnreported, WATERMARK_OVERLAP_MS, type LineWatermark } from './lineTranscript';

export interface UnreadChatRead {
  chatId: string;
  chatName: string;
  previous: LineWatermark | null;
  fresh: ParsedMessage[];
  more: boolean;
}

export interface UnreadChatsArgs {
  chatIds: readonly string[];
  query: string;
  limit: number;
  sinceLastRun: boolean;
  previous: Readonly<Record<string, LineWatermark>>;
}

export async function readUnreadChats(access: ReaderAccess, args: UnreadChatsArgs): Promise<{ chats: UnreadChatRead[]; moreChats: boolean }> {
  const { chatIds, limit, sinceLastRun } = args;
  const named = chatIds.length > 0;
  const found = await readUnread(access, {
    limitChats: named ? chatIds.length : DEFAULT_UNREAD_CHATS + 1,
    ...(named ? { only: new Set(chatIds), includeOfficial: true, includeHidden: true } : {}),
    perChatLimit: sinceLastRun || args.query ? MAX_LIMIT : Math.min(limit + 1, MAX_LIMIT),
  }, null);
  const entries = named ? found : found.slice(0, DEFAULT_UNREAD_CHATS);
  const chats = entries.map(({ chat }) => {
    const previous = sinceLastRun ? args.previous[chat.chat_id] ?? null : null;
    const hits = chat.messages.filter((msg) => !msg.event && contains(msg, args.query));
    const wanted = sinceLastRun ? pickUnreported(hits.filter((msg) => isLater(msg, previous)), previous) : hits;
    return {
      chatId: chat.chat_id,
      chatName: chat.name,
      previous,
      fresh: sinceLastRun ? wanted.slice(0, limit) : wanted.slice(-limit),
      more: wanted.length > limit,
    };
  });
  return { chats, moreChats: found.length > entries.length };
}

function isLater(msg: ParsedMessage, previous: LineWatermark | null): boolean {
  return previous === null || messageTs(msg) >= previous.lastTs - WATERMARK_OVERLAP_MS;
}

function contains(msg: ParsedMessage, query: string): boolean {
  const words = searchTerms(query);
  if (words.length === 0) return true;
  const shown = foldString([msg.content, msg.filename, msg.title, msg.description, msg.url].filter(Boolean).join(' '));
  return words.every((word) => shown.includes(word));
}
