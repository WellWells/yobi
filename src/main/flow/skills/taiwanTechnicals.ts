export interface TechnicalBar { date: string; close: number; volume: number | null; high?: number | null; low?: number | null; afterGap?: true }

export const TECHNICAL_LOOKBACK_DAYS = 120;

const KD_DAYS = 9;
const KD_WARM_UP = 20;

export function isTaiwanSecurity(symbol: string): boolean {
  return /^\d{4,6}[A-Z]?\.TWO?$/i.test(symbol);
}

export function withTaiwanMarket(symbol: string): string {
  return /^(?:\d{4}|00\d{2,4}[A-Z]?)$/i.test(symbol) ? `${symbol}.TW` : symbol;
}

export function otherTaiwanMarket(symbol: string): string | null {
  if (!isTaiwanSecurity(symbol)) return null;
  const [code, suffix] = symbol.toUpperCase().split('.');
  return `${code}.${suffix === 'TW' ? 'TWO' : 'TW'}`;
}

export function taiwanLotShares(symbol: string): number {
  return /^\d+K(?:\.|$)/i.test(symbol) ? 100 : 1_000;
}

export const round = (value: number, decimals: number): number => Number(value.toFixed(decimals));
export const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

function average(bars: readonly TechnicalBar[], days: number): number | null {
  return bars.length < days ? null : mean(bars.slice(-days).map((bar) => bar.close));
}

const TREND_DAYS = 5;

function trend(bars: readonly TechnicalBar[], days: number): 'rising' | 'falling' | 'flat' | null {
  const [now, before] = [average(bars, days), average(bars.slice(0, -TREND_DAYS), days)];
  if (now === null || before === null) return null;
  return now === before ? 'flat' : now > before ? 'rising' : 'falling';
}

interface Kd { k: number; d: number; lastCross: { date: string; type: 'golden' | 'death' } | null }

function kd(bars: readonly TechnicalBar[]): Kd | null {
  if (bars.length < KD_DAYS + KD_WARM_UP || bars.some((bar) => typeof bar.high !== 'number' || typeof bar.low !== 'number')) return null;
  let [k, d] = [50, 50];
  let lastCross: Kd['lastCross'] = null;
  for (let i = KD_DAYS - 1; i < bars.length; i += 1) {
    const span = bars.slice(i - KD_DAYS + 1, i + 1);
    const high = Math.max(...span.map((bar) => bar.high as number));
    const low = Math.min(...span.map((bar) => bar.low as number));
    const rsv = high === low ? 50 : ((bars[i].close - low) / (high - low)) * 100;
    const before = k - d;
    k = (k * 2 + rsv) / 3;
    d = (d * 2 + k) / 3;
    if (i >= KD_DAYS + KD_WARM_UP - 1 && before * (k - d) < 0) lastCross = { date: bars[i].date, type: k > d ? 'golden' : 'death' };
  }
  return { k: round(k, 1), d: round(d, 1), lastCross };
}

export function taiwanTechnicals(bars: readonly TechnicalBar[], opts: { decimals: number; intraday: boolean; brief?: boolean }): Record<string, unknown> | null {
  const last = bars.at(-1);
  if (!last || !bars.some((bar) => (bar.volume ?? 0) > 0)) return null;
  const line = (days: number): Record<string, unknown> => {
    const value = average(bars, days);
    const going = opts.brief || days === 5 ? null : trend(bars, days);
    return value === null ? {} : { ...(opts.brief ? {} : { [`ma${days}`]: round(value, opts.decimals) }), ...(going ? { [`ma${days}Trend`]: going } : {}), [`closeVsMa${days}Pct`]: round(((last.close - value) / value) * 100, 2) };
  };
  const traded = bars.filter((bar) => bar.volume !== null).slice(-20).map((bar) => bar.volume ?? 0);
  const usual = traded.length === 20 && !opts.intraday && last.volume !== null ? mean(traded) : 0;
  const momentum = opts.brief ? null : kd(bars);
  const out = {
    ...(opts.brief ? {} : line(5)), ...line(20), ...line(60),
    ...(usual > 0 && !opts.brief ? { lastDayVolumeVs20dAvg: round((traded.at(-1) ?? 0) / usual, 2) } : {}),
    ...(momentum ? { k: momentum.k, d: momentum.d, ...(momentum.lastCross ? { lastKdCross: `${momentum.lastCross.type} ${momentum.lastCross.date}` } : {}) } : {}),
  };
  return Object.keys(out).length > 0 ? out : null;
}
