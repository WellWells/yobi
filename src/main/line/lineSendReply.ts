import { LineError } from './errors';
import { clipRunes, goQuote } from './lineGoText';
import type { LineReader } from './reader';
import type { ParsedMessage } from './schema';

export interface ReplyTarget {
  id: string;
  sender: string;
  sent_at: string;
  type: string;
  content?: string;
}

const needsId = (flag: string): string => `${flag} needs a LINE message id (digits), such as an id from line_get_history with ids: true, line_search_messages or line_get_unread with ids: true`;

export function checkReplyId(id: string): void {
  if (/^[0-9]+$/.test(id)) return;
  throw new LineError('INVALID_ARGUMENT', `${needsId('reply_to')}; got ${goQuote(id)}`);
}

export function replyToArgument(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value;
  throw new LineError('INVALID_ARGUMENT', `${needsId('reply_to')}; got the ${typeof value} ${String(value)}, pass the id as a string`);
}

export function replyTarget(reader: LineReader, chatId: string, id: string): ReplyTarget {
  return targetMessage(reader, chatId, id, 'reply_to', 'replied to').target;
}

export function targetMessage(reader: LineReader, chatId: string, id: string, flag: string, verb: string): { target: ReplyTarget; message: ParsedMessage } {
  if (!/^[0-9]+$/.test(id)) throw new LineError('INVALID_ARGUMENT', `${needsId(flag)}; got ${goQuote(id)}`);
  const at = reader.messageChat(id);
  if (at !== chatId) {
    throw new LineError('INVALID_ARGUMENT', `message ${id} is not in this chat (it is in ${at}); ${flag} must name a message of the chat you send to`);
  }
  const m = reader.storedMessage(id);
  if (!m) throw new LineError('INVALID_ARGUMENT', `no message with id ${id} in the local database`);
  if (m.type === 'event') {
    throw new LineError('INVALID_ARGUMENT', `message ${id} is a system event, not a message; ${flag} must name a message someone sent`);
  }
  if (m.type === 'unsent') {
    throw new LineError('INVALID_ARGUMENT', `message ${id} was unsent by its sender, so it cannot be ${verb}`);
  }
  const target: ReplyTarget = { id, sender: m.sender ?? '', sent_at: m.sent_at ?? '', type: m.type };
  const content = clipRunes(m.content ?? m.filename ?? '', 100);
  if (content) target.content = content;
  return { target, message: m };
}
