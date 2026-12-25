import { mentionSpans, parseMeta, type MentionSpan } from './lineMessageParts';
import type { ReaderAccess } from './reader';
import { parseMessageRow, type MessageRow, type ParsedMessage } from './schema';

const MESSAGE_TABLE = '_message';
const NO_NAMES = new Map<string, string>();

export interface MessageMark {
  byRow: boolean;
  rowId: number;
  createdMs: number;
}

export interface WatchedMessage {
  rowId: number;
  chatId: string;
  createdMs: number;
  message: ParsedMessage;
  mentions: MentionSpan[];
}

type Access = Pick<ReaderAccess, 'all' | 'get' | 'columns'>;

export function latestMessageMark(access: Access): MessageMark {
  const createdMs = Number(access.get(`SELECT max(_createdTime) AS t FROM ${MESSAGE_TABLE}`)?.t) || 0;
  const latestRow = access.get(`SELECT max(rowid) AS r FROM ${MESSAGE_TABLE}`);
  return { byRow: latestRow !== undefined, rowId: Number(latestRow?.r) || 0, createdMs };
}

export function markBefore(access: Pick<ReaderAccess, 'get'>, messageId: string): MessageMark | undefined {
  const withRow = access.get(`SELECT rowid AS _rowid, _createdTime FROM ${MESSAGE_TABLE} WHERE _id = ?`, [messageId]);
  const row = withRow ?? access.get(`SELECT _createdTime FROM ${MESSAGE_TABLE} WHERE _id = ?`, [messageId]);
  if (!row) return undefined;
  return { byRow: withRow !== undefined, rowId: Number(withRow?._rowid ?? 0) - 1, createdMs: Number(row._createdTime) - 1 };
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(',');
}

const WAKE_FOLDS: ReadonlyArray<readonly [string, string]> = [
  ['ｙ', 'y'], ['Ｙ', 'y'], ['ｏ', 'o'], ['Ｏ', 'o'], ['ｂ', 'b'], ['Ｂ', 'b'], ['ｉ', 'i'], ['Ｉ', 'i'], ['＠', '@'],
];
const LEADING_BLANKS = ' \t\r\n　';

function wakeWordPrefilter(): string {
  const folded = WAKE_FOLDS.reduce((expr, [from, to]) => `replace(${expr}, '${from}', '${to}')`, `ltrim(coalesce(_text, ''), '${LEADING_BLANKS}')`);
  return `(${folded} LIKE 'yobi%' OR ${folded} LIKE '@yobi%')`;
}

export function watchedMessagesAfter(
  access: Access,
  mark: MessageMark,
  opts: { ownIds: ReadonlySet<string>; limit: number; waitingForImages?: string[] },
): WatchedMessage[] {
  const own = [...opts.ownIds];
  const byRow = mark.byRow;
  const scope = ["substr(_chatId, 1, 1) = 'c'"];
  const stored = access.columns(MESSAGE_TABLE);
  if (stored.has('_text') && stored.has('_contentType')) {
    scope.push(`(substr(_chatId, 1, 1) = 'u' AND _from = _chatId AND coalesce(_contentType, 0) = 0 AND ${wakeWordPrefilter()})`);
  }
  const params: unknown[] = [byRow ? mark.rowId : mark.createdMs];
  const waiting = opts.waitingForImages ?? [];
  if (waiting.length && stored.has('_contentType')) {
    scope.push(`(_chatId IN (${placeholders(waiting.length)}) AND _from = _chatId AND _contentType IN (1,14))`);
    params.push(...waiting);
  }
  if (own.length > 0) {
    scope.push(`_from IN (${placeholders(own.length)})`);
    params.push(...own);
  }
  const after = byRow ? 'rowid > ?' : '_createdTime > ?';
  const columns = byRow ? 'rowid AS _rowid, *' : '*';
  const order = byRow ? 'rowid' : '_createdTime';
  const rows = access.all(
    `SELECT ${columns} FROM ${MESSAGE_TABLE} WHERE ${after} AND (${scope.join(' OR ')}) ORDER BY ${order} ASC LIMIT ?`,
    [...params, opts.limit],
  );
  return rows.map((row) => {
    const stored = row as MessageRow;
    return {
      rowId: Number(row._rowid) || 0,
      chatId: String(row._chatId ?? ''),
      createdMs: Number(row._createdTime) || 0,
      message: parseMessageRow(stored, NO_NAMES, opts.ownIds),
      mentions: mentionSpans(parseMeta(stored._contentMetadata), stored._text ?? ''),
    };
  });
}

export function chatMessagesAfter(
  access: Pick<ReaderAccess, 'all' | 'parser'>,
  mark: MessageMark,
  opts: { chatIds: readonly string[]; limit: number },
): WatchedMessage[] {
  if (opts.chatIds.length === 0) return [];
  const after = mark.byRow ? 'rowid > ?' : '_createdTime > ?';
  const columns = mark.byRow ? 'rowid AS _rowid, *' : '*';
  const order = mark.byRow ? 'rowid' : '_createdTime';
  const rows = access.all(
    `SELECT ${columns} FROM ${MESSAGE_TABLE} WHERE ${after} AND _chatId IN (${placeholders(opts.chatIds.length)}) ORDER BY ${order} ASC LIMIT ?`,
    [mark.byRow ? mark.rowId : mark.createdMs, ...opts.chatIds, opts.limit],
  );
  const parse = access.parser();
  return rows.map((row) => ({
    rowId: Number(row._rowid) || 0,
    chatId: String(row._chatId ?? ''),
    createdMs: Number(row._createdTime) || 0,
    message: parse(row),
    mentions: [],
  }));
}
