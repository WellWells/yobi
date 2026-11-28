import * as fs from 'node:fs/promises';
import { LOG_STAMP_PATTERN, logMatcher } from '../shared/logLine';
import type { LogHistoryRequest, LogHistoryResult } from '../shared/logLine';

/** What the Logs page holds of earlier sessions; the same size as its buffer for this one. */
export const LOG_HISTORY_LIMIT = 5_000;

/** Lines handled between two yields, so searching the archive never holds up the main process. */
const YIELD_EVERY = 4_000;

const STAMP_HEAD = /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] /;

/** Splits a log file into entries: a line without a stamp belongs to the entry above it. */
function toEntries(content: string): string[] {
  const entries: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    if (STAMP_HEAD.test(line) || entries.length === 0) entries.push(line);
    else entries[entries.length - 1] += `\n${line}`;
  }
  // The file ends with a newline, which leaves one empty continuation behind.
  return entries.map((entry) => entry.trimEnd()).filter((entry) => STAMP_HEAD.test(entry));
}

function stampOf(entry: string): string {
  const match = LOG_STAMP_PATTERN.exec(entry);
  return match ? `${match[1] ?? ''} ${match[2]}` : '';
}

/**
 * Index of the first entry that is not older than `before`, the oldest line the page holds. Within
 * the same second the line itself marks the spot; not found there, the whole second counts as the
 * page's, so a line is never listed twice.
 */
function cutAt(entries: string[], before: string): number {
  const stamp = stampOf(before);
  let end = entries.length;
  while (end > 0 && stampOf(entries[end - 1]) > stamp) end--;
  let start = end;
  while (start > 0 && stampOf(entries[start - 1]) === stamp) start--;
  const found = entries.slice(start, end).indexOf(before.trimEnd());
  return found === -1 ? start : start + found;
}

async function readIfPresent(file: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw err;
  }
}

const STAMP_TO_MINUTE = 'YYYY-MM-DD HH:MM'.length;

/** The stamp a file starts with, without reading the rest of it. */
async function firstStamp(file: string): Promise<string> {
  let handle: fs.FileHandle;
  try {
    handle = await fs.open(file, 'r');
  } catch {
    return '';
  }
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(32), 0, 32, 0);
    const head = buffer.toString('utf8', 0, bytesRead);
    return STAMP_HEAD.test(head) ? head.slice(1, 1 + STAMP_TO_MINUTE) : '';
  } finally {
    await handle.close();
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => { setImmediate(resolve); });
}

/**
 * Searches the log files for what the Logs page is filtered to, newest first, stopping once the
 * limit is reached. `files` go newest to oldest, the order the rotation names them.
 */
export async function readLogHistory(
  files: readonly string[],
  request: LogHistoryRequest,
  limit: number = LOG_HISTORY_LIMIT,
): Promise<LogHistoryResult> {
  const matches = logMatcher(request);
  const found: string[] = [];
  let truncated = false;
  let since = '';
  let handled = 0;

  for (const file of files) {
    since = (await firstStamp(file)) || since;
    if (truncated) continue;
    const entries = toEntries(await readIfPresent(file));
    const end = request.before ? cutAt(entries, request.before) : entries.length;
    for (let i = end - 1; i >= 0; i--) {
      handled++;
      if (handled % YIELD_EVERY === 0) await yieldToEventLoop();
      if (matches && !matches(entries[i])) continue;
      if (found.length >= limit) {
        truncated = true;
        break;
      }
      found.push(entries[i]);
    }
  }
  return { lines: found.reverse(), truncated, since };
}
