import { parseNumberField } from './numberField';

export type MarketSession = 'open' | 'closed' | '';

export type YahooMeta = Record<string, unknown>;

export function utcOffsetLabel(offsetSec: number): string {
  const sign = offsetSec < 0 ? '-' : '+';
  const abs = Math.abs(Math.round(offsetSec / 60));
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `UTC${sign}${hours}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`;
}

export function formatExchangeTime(epochSec: number, offsetSec: number): string {
  const iso = new Date((epochSec + offsetSec) * 1_000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} (${utcOffsetLabel(offsetSec)})`;
}

const ZONE_FORMATS = new Map<string, Intl.DateTimeFormat>();

function zoneFormat(zone: string): Intl.DateTimeFormat {
  const format = ZONE_FORMATS.get(zone) ?? new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' });
  ZONE_FORMATS.set(zone, format);
  return format;
}

export function offsetFromZone(zone: string, epochSec: number): number | null {
  try {
    const part = zoneFormat(zone)
      .formatToParts(new Date(epochSec * 1_000))
      .find((p) => p.type === 'timeZoneName')?.value ?? '';
    if (part === 'GMT') return 0;
    const match = /^GMT([+-])(\d{1,2}):?(\d{2})?$/.exec(part);
    if (!match) return null;
    const sec = Number(match[2]) * 3_600 + Number(match[3] ?? 0) * 60;
    return match[1] === '-' ? -sec : sec;
  } catch {
    return null;
  }
}

export function exchangeOffsetSec(meta: YahooMeta, epochSec: number): number {
  const direct = parseNumberField(meta.gmtoffset);
  if (direct !== null) return direct;
  const zone = typeof meta.exchangeTimezoneName === 'string' ? meta.exchangeTimezoneName : '';
  return (zone && offsetFromZone(zone, epochSec)) || 0;
}

export function exchangeDateOf(meta: YahooMeta, epochSec: number): string {
  const zone = typeof meta.exchangeTimezoneName === 'string' ? meta.exchangeTimezoneName : '';
  const offset = (zone ? offsetFromZone(zone, epochSec) : null) ?? parseNumberField(meta.gmtoffset) ?? 0;
  return new Date((epochSec + offset) * 1_000).toISOString().slice(0, 10);
}

export function quoteTimeOf(meta: YahooMeta): string {
  const t = parseNumberField(meta.regularMarketTime);
  return t === null ? '' : formatExchangeTime(t, exchangeOffsetSec(meta, t));
}

export function marketSession(meta: YahooMeta, nowSec: number = Math.floor(Date.now() / 1_000)): MarketSession {
  const period = meta.currentTradingPeriod as { regular?: { start?: unknown; end?: unknown } } | undefined;
  const start = parseNumberField(period?.regular?.start);
  const end = parseNumberField(period?.regular?.end);
  if (start === null || end === null || end <= start) return '';
  if (nowSec < start || nowSec >= end) return 'closed';
  const traded = parseNumberField(meta.regularMarketTime);
  if (traded === null) return '';
  return traded >= start && traded < end ? 'open' : 'closed';
}

export function formatUtcStamp(raw: string): string {
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? formatExchangeTime(Math.floor(ms / 1_000), 0) : raw;
}
