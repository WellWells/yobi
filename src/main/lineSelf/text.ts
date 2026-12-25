import { addressedText } from '../botChat/wakeWord';
import type { MentionSpan } from '../line/lineMessageParts';

export { addressedText } from '../botChat/wakeWord';

export const LINE_SELF_REPLY_PREFIX = '[Yobi] ';
const REPLY_MARK = LINE_SELF_REPLY_PREFIX.trim();

const SEPARATORS_AT_START = /^[\s,，:：、]+/u;

export function isYobiReply(text: string): boolean {
  return text.trimStart().startsWith(REPLY_MARK);
}

export function mentionedRequest(text: string, mentions: readonly MentionSpan[], ownMid: string): string | null {
  const own = mentions.filter((mention) => mention.id === ownMid);
  if (!ownMid || own.length === 0) return null;
  const spans = own
    .flatMap((mention) => (mention.at && /^[@＠]/u.test(text.slice(mention.at.start)) ? [mention.at] : []))
    .sort((a, b) => b.start - a.start);
  let rest = text;
  let limit = text.length;
  for (const { start, end } of spans) {
    if (end > limit) continue;
    rest = rest.slice(0, start) + rest.slice(end);
    limit = start;
  }
  const request = rest.trim().replace(SEPARATORS_AT_START, '');
  return addressedText(request) ?? request;
}

export function groupRequest(text: string, mentions: readonly MentionSpan[], ownMid: string): string | null {
  return mentionedRequest(text, mentions, ownMid) ?? addressedText(text);
}

export function withReplyPrefix(text: string): string {
  return `${LINE_SELF_REPLY_PREFIX}${text}`;
}

export function numberedMenu(text: string, labels: readonly string[]): string {
  if (labels.length === 0) return text;
  const lines = labels.map((label, index) => `${index + 1}. ${label}`);
  return [text.trim(), lines.join('\n')].filter(Boolean).join('\n\n');
}

export function hasNumberedList(text: string): boolean {
  return isYobiReply(text) && /^(?:\s*\[Yobi\])?\s*1[.)、](?!\d) ?\S/mu.test(text.normalize('NFKC'));
}

export function typedNumber(text: string): number | null {
  const typed = /^(\d{1,2})\s*[.)。]?$/u.exec(text.normalize('NFKC').trim());
  return typed ? Number(typed[1]) : null;
}

export function menuPick(text: string, lines: readonly string[]): string | null {
  const picked = typedNumber(text);
  return picked === null ? null : lines[picked - 1] ?? null;
}
