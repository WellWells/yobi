import type { YtdlFailureCategory } from '../../shared/ytdl';

export type YtdlFailureRule = readonly [YtdlFailureCategory, RegExp];

const MACHINE_RULES: readonly YtdlFailureRule[] = [
  ['firewall', /WinError 10013|An attempt was made to access a socket in a way forbidden|嘗試存取通訊端被拒絕|以一种访问权限不允许的方式做了一个访问套接字的尝试|urlopen error \[Errno 13\]|\[Errno 13\][^\n]*(?:connect|socket)/i],
  ['disk', /WinError (?:112|39)\b|No space left on device|ENOSPC|There is not enough space|\[Errno 28\]/i],
];

const RULES: readonly YtdlFailureRule[] = [
  ['live', /This live event will begin|\bis (?:currently )?live\b|Premieres in/i],
  ['restricted', /members-only|Join this channel|confirm your age|age[- ]restricted|available in your country|Private video/i],
  ['blocked', /HTTP Error 403|Sign in to confirm you|not a bot|HTTP Error 429/i],
  ['restricted', /Video unavailable/i],
  ['formatMissing', /Requested format is not available/i],
  ['youtubeChanged', /Unable to extract|nsig extraction failed|Signature extraction failed|Failed to extract any player response/i],
  ['network', /timed out|Connection reset|Connection refused|getaddrinfo|Temporary failure in name resolution|Network is unreachable|Unable to download webpage|Remote end closed connection|IncompleteRead/i],
];

function decisiveText(stderr: string): string {
  const errors = stderr.split(/\r?\n/).filter((line) => /^\s*ERROR:/.test(line));
  return errors.length > 0 ? errors.join('\n') : stderr;
}

export function classifyYtdlFailure(
  stderr: string,
  exitCode: number | null,
  siteRules: readonly YtdlFailureRule[] = [],
): YtdlFailureCategory {
  if (exitCode === 0) return 'other';
  const text = decisiveText(stderr);
  for (const [category, pattern] of [...MACHINE_RULES, ...siteRules, ...RULES]) {
    if (pattern.test(text)) return category;
  }
  return 'other';
}

export const HTTP_412_BLOCKED: YtdlFailureRule = ['blocked', /HTTP Error 412/i];

export function classifySiteCheckFailure(stderr: string, exitCode: number | null): YtdlFailureCategory {
  return classifyYtdlFailure(stderr, exitCode, [HTTP_412_BLOCKED]);
}

const STDERR_TAIL_MAX = 2_000;

export function maskYtdlStderr(stderr: string): string {
  const masked = stderr.replace(/(https?:\/\/[^\s?#"'<>]*)\?[^\s"'<>]*/gi, '$1?…');
  return masked.length > STDERR_TAIL_MAX ? masked.slice(-STDERR_TAIL_MAX) : masked;
}

const FAILURE_MESSAGES: Record<YtdlFailureCategory, (site: string) => string> = {
  youtubeChanged: (site) => `yt-dlp could not read ${site}; a newer yt-dlp is needed`,
  formatMissing: () => 'yt-dlp was not offered the requested quality',
  blocked: (site) => `${site} refused the download (bot check or rate limit)`,
  restricted: () => 'the video is private, members-only, age-restricted or not available here',
  live: () => 'the video is a live stream or premiere that has not ended',
  network: (site) => `the network connection to ${site} failed`,
  firewall: () => 'a firewall blocked yt-dlp from connecting',
  disk: () => 'the disk is full',
  other: () => 'yt-dlp failed',
};

export function ytdlFailureMessage(category: YtdlFailureCategory, site = 'the site'): string {
  return FAILURE_MESSAGES[category](site);
}

export class YtdlError extends Error {
  readonly category: YtdlFailureCategory;
  readonly stderrTail: string;

  constructor(category: YtdlFailureCategory, message?: string, stderrTail = '') {
    super(message ?? ytdlFailureMessage(category));
    this.name = 'YtdlError';
    this.category = category;
    this.stderrTail = stderrTail;
  }
}
