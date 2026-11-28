import { charWidth, displayWidth } from '../utils/displayWidth';
import { LOG_LEVELS } from '../../../shared/logLine';
import type { LogLevel } from '../../../shared/logLine';

export { displayWidth };

export {
  LOG_LEVELS,
  LOG_STAMP_PATTERN,
  classifyTone,
  filterLogs,
  isAllLevels,
  parseLogLine,
  scopeRoot,
  splitLogLine,
} from '../../../shared/logLine';
export type { LogFilter, LogLevel, LogTone, ParsedLogLine, SplitLogLine } from '../../../shared/logLine';

const URL_PATTERN = /https?:\/\/\S+/g;
const URL_TRAILING = /["'>)\]},.;:]+$/;
const URL_WIDTH_BUDGET = 64;
const URL_TAIL_WIDTH = 18;

function decodeUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

export function shortenUrl(url: string): string {
  const decoded = decodeUrl(url);
  if (displayWidth(decoded) <= URL_WIDTH_BUDGET) return decoded;

  const chars = [...decoded];
  const tail: string[] = [];
  let tailWidth = 0;
  for (let i = chars.length - 1; i >= 0; i -= 1) {
    const width = charWidth(chars[i]);
    if (tailWidth + width > URL_TAIL_WIDTH) break;
    tail.unshift(chars[i]);
    tailWidth += width;
  }

  const headBudget = URL_WIDTH_BUDGET - tailWidth - 1;
  const head: string[] = [];
  let headWidth = 0;
  for (const char of chars) {
    const width = charWidth(char);
    if (headWidth + width > headBudget) break;
    head.push(char);
    headWidth += width;
  }

  return `${head.join('')}…${tail.join('')}`;
}

export interface LogSegment {
  text: string;
  href?: string;
}

// A URL clipped where the line was written ends in "…" and would open the wrong page.
function openableHref(url: string): string | undefined {
  if (url.includes('…')) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

export function splitLogUrls(text: string): LogSegment[] {
  const segments: LogSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0;
    const trailing = URL_TRAILING.exec(match[0])?.[0] ?? '';
    const url = trailing ? match[0].slice(0, -trailing.length) : match[0];
    if (start > cursor) segments.push({ text: text.slice(cursor, start) });
    const href = openableHref(url);
    segments.push(href ? { text: shortenUrl(url), href } : { text: shortenUrl(url) });
    cursor = start + url.length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });
  return segments;
}

export function toggleLevel(levels: readonly LogLevel[], level: LogLevel): LogLevel[] {
  const next = levels.includes(level)
    ? levels.filter((l) => l !== level)
    : LOG_LEVELS.filter((l) => l === level || levels.includes(l));
  return next.length === 0 ? [...LOG_LEVELS] : next;
}

export function isolateLevel(levels: readonly LogLevel[], level: LogLevel): LogLevel[] {
  const alreadyAlone = levels.length === 1 && levels[0] === level;
  return alreadyAlone ? [...LOG_LEVELS] : [level];
}

export function toggleScope(current: string, scope: string): string {
  return current === scope ? '' : scope;
}
