/**
 * How a log line reads: its stamp, scope and level. One copy, because the Logs page filters the
 * lines of this session with it and main searches the log files with it; the two must agree on
 * what counts as an error or as one flow's line.
 */
export type LogLevel = 'error' | 'warning' | 'info';

export type LogTone = 'error' | 'warning' | 'success' | 'active' | 'plain';

export const LOG_LEVELS: readonly LogLevel[] = ['error', 'warning', 'info'];

const TONE_LEVEL: Record<LogTone, LogLevel> = {
  error: 'error',
  warning: 'warning',
  success: 'info',
  active: 'info',
  plain: 'info',
};

const TONE_MARKERS: [LogTone, string[]][] = [
  ['error', ['❌', '🛑']],
  ['warning', ['⚠️', '🔒', '👻', '🚫', '⛔']],
  ['success', ['✅', '💾', '📋', '🎉', '🚀']],
  ['active', ['⏳', '📤', '🔥', '▶️', '🔄', '🤖', '🧵', '↪️', '⏹️', '🔐']],
  ['plain', ['ℹ️', '🧪', '📥', '⌨️', '💬', '📡', '🧹', '✂️', '🔍']],
];

export function classifyTone(msg: string): LogTone {
  for (const [tone, markers] of TONE_MARKERS) {
    if (markers.some((marker) => msg.includes(marker))) return tone;
  }
  if (/\berrors?\b|\bfailed\b|\bfailure\b|\bexception\b/i.test(msg)) return 'error';
  if (/\bwarn(ing)?\b/i.test(msg)) return 'warning';
  return 'plain';
}

export function isAllLevels(levels: readonly LogLevel[]): boolean {
  return LOG_LEVELS.every((level) => levels.includes(level));
}

/** `[2026-11-25 00:15:02] …`; the date is optional so a line without one still reads. */
export const LOG_STAMP_PATTERN = /^\[(?:(\d{4}-\d{2}-\d{2}) )?(\d{2}:\d{2}:\d{2})\] (.*)$/s;

export interface SplitLogLine {
  /** `YYYY-MM-DD`, empty when the line carries no date. */
  date: string;
  time: string;
  message: string;
}

export function splitLogLine(log: string): SplitLogLine {
  const match = LOG_STAMP_PATTERN.exec(log);
  return match
    ? { date: match[1] ?? '', time: match[2], message: match[3] }
    : { date: '', time: '', message: log };
}

const LEADING_GLYPH = /^((?![\x00-\x7F])[^\p{L}\p{N}\s\[]{1,6})\s*/u;
const LEADING_SCOPE = /^\[([^\]]{1,64})\]\s*/;
const RUN_START = /^(?:▶️ \[.+\] Executing flow\b|🚀 Yobi\b)/u;

export interface ParsedLogLine {
  date: string;
  time: string;
  glyph: string;
  scope: string;
  depth: number;
  text: string;
  level: LogLevel;
  tone: LogTone;
  startsRun: boolean;
}

export function parseLogLine(log: string): ParsedLogLine {
  const { date, time, message } = splitLogLine(log);
  let rest = message;
  let glyph = '';

  const takeGlyph = (): void => {
    if (glyph) return;
    const match = LEADING_GLYPH.exec(rest);
    if (!match) return;
    glyph = match[1];
    rest = rest.slice(match[0].length);
  };

  takeGlyph();
  const scopeMatch = LEADING_SCOPE.exec(rest);
  const scope = scopeMatch ? scopeMatch[1].trim() : '';
  if (scopeMatch) rest = rest.slice(scopeMatch[0].length);
  takeGlyph();

  const tone = classifyTone(message);
  return {
    date,
    time,
    glyph,
    scope,
    depth: scope.split('▸').length - 1,
    text: rest,
    level: TONE_LEVEL[tone],
    tone,
    startsRun: RUN_START.test(message),
  };
}

export function scopeRoot(scope: string): string {
  return scope.split('▸')[0].trim();
}

export interface LogFilter {
  query: string;
  levels: readonly LogLevel[];
  scope: string;
}

/** The filter as one predicate; null when it lets everything through. */
export function logMatcher(filter: LogFilter): ((log: string) => boolean) | null {
  const needle = filter.query.trim().toLowerCase();
  const allLevels = isAllLevels(filter.levels);
  if (!needle && allLevels && !filter.scope) return null;
  return (log) => {
    if (needle && !log.toLowerCase().includes(needle)) return false;
    // The bracket is literal in every line of that scope, so most lines stop here, unparsed.
    if (filter.scope && !log.includes(`[${filter.scope}`)) return false;
    if (allLevels && !filter.scope) return true;
    const parsed = parseLogLine(log);
    if (!allLevels && !filter.levels.includes(parsed.level)) return false;
    return !filter.scope || scopeRoot(parsed.scope) === filter.scope;
  };
}

export function filterLogs(logs: string[], filter: LogFilter): string[] {
  const matches = logMatcher(filter);
  return matches ? logs.filter(matches) : logs;
}

/** What the Logs page asks main for: earlier lines, from the log files. */
export interface LogHistoryRequest extends LogFilter {
  /** The oldest line the page already has; only lines written before it are returned. */
  before?: string;
}

export interface LogHistoryResult {
  /** Oldest first. */
  lines: string[];
  /** More lines matched than were returned; the oldest were left out. */
  truncated: boolean;
  /** Stamp of the oldest line still on disk (`YYYY-MM-DD HH:MM`), empty when there is none. */
  since: string;
}
