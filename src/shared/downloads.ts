export const DOWNLOADS_SUBFOLDER = 'Yobi';

const DAY_MS = 24 * 60 * 60_000;

export const DOWNLOADS_KEEP_MS = 3 * DAY_MS;

export const DOWNLOADS_KEEP_CHOICES = ['1d', '3d', '7d', 'keep'] as const;
export type DownloadsKeep = typeof DOWNLOADS_KEEP_CHOICES[number];

export const DEFAULT_DOWNLOADS_KEEP: DownloadsKeep = '3d';

const KEEP_DAYS = { '1d': 1, '3d': 3, '7d': 7 } as const;

export function isDownloadsKeep(value: unknown): value is DownloadsKeep {
  return typeof value === 'string' && (DOWNLOADS_KEEP_CHOICES as readonly string[]).includes(value);
}

export function normalizeDownloadsKeep(value: unknown): DownloadsKeep {
  return isDownloadsKeep(value) ? value : DEFAULT_DOWNLOADS_KEEP;
}

export const BOT_DOWNLOAD_CAP_CHOICES = ['50', '100', '200', '500', 'none'] as const;
export type BotDownloadCap = typeof BOT_DOWNLOAD_CAP_CHOICES[number];

export const DEFAULT_BOT_DOWNLOAD_CAP: BotDownloadCap = '100';

export function isBotDownloadCap(value: unknown): value is BotDownloadCap {
  return typeof value === 'string' && (BOT_DOWNLOAD_CAP_CHOICES as readonly string[]).includes(value);
}

export function normalizeBotDownloadCap(value: unknown): BotDownloadCap {
  return isBotDownloadCap(value) ? value : DEFAULT_BOT_DOWNLOAD_CAP;
}

export function botDownloadCapBytes(choice: BotDownloadCap): number | null {
  return choice === 'none' ? null : Number(choice) * 1_000_000;
}

export function botDownloadCapKey(platform: string, userId: string): string {
  return `${platform}:${userId}`;
}

const MAX_ACCOUNT_CAPS = 5_000;

export function normalizeBotDownloadCaps(raw: unknown): Record<string, BotDownloadCap> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const caps: Record<string, BotDownloadCap> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_ACCOUNT_CAPS)) {
    if (/^[A-Za-z]+:[\w.-]{1,128}$/.test(key) && isBotDownloadCap(value)) caps[key] = value;
  }
  return caps;
}

export function downloadsKeepMs(choice: DownloadsKeep): number | null {
  return choice === 'keep' ? null : KEEP_DAYS[choice] * DAY_MS;
}
