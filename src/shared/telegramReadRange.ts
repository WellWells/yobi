export const TELEGRAM_READ_RANGES = ['last24h', 'today', 'yesterday', 'last3d'] as const;

export type TelegramReadRange = (typeof TELEGRAM_READ_RANGES)[number];

export const DEFAULT_TELEGRAM_READ_RANGE: TelegramReadRange = 'last24h';

export function isTelegramReadRange(value: string): value is TelegramReadRange {
  return (TELEGRAM_READ_RANGES as readonly string[]).includes(value);
}
