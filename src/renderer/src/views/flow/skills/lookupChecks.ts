import { fillTemplate } from '../../../../../shared/fillTemplate';
import { MAX_HISTORY_YEARS, readForecastWindow, readHistoryWindow } from '../../../../../shared/lookupDateWindows';

const HAS_VAR = /\{\{[^}]*\}\}/;

function knownOnly(config: Record<string, string>, keys: readonly string[]): Record<string, string> {
  const known = { ...config };
  for (const key of keys) if (HAS_VAR.test(known[key] ?? '')) known[key] = '';
  return known;
}

export interface FieldRefusal {
  field: 'period' | 'date' | 'hours';
  key: string;
  value: string;
}

export function refusalText(refusal: FieldRefusal | null, field: FieldRefusal['field'], t: (key: string) => string): string | undefined {
  if (!refusal || refusal.field !== field) return undefined;
  return fillTemplate(t(refusal.key), { value: refusal.value, years: String(MAX_HISTORY_YEARS) });
}

export function historyRefusal(config: Record<string, string>, now: Date = new Date()): FieldRefusal | null {
  const known = knownOnly(config, ['period', 'date']);
  const window = readHistoryWindow(known, now);
  if (window.ok) return null;
  const inDate = window.reason === 'date' && window.value === (known.date ?? '').trim();
  return {
    field: inDate ? 'date' : 'period',
    key: window.reason === 'period' ? 'flow.error.marketPeriod' : 'flow.error.marketDate',
    value: window.value,
  };
}

export function forecastRefusal(config: Record<string, string>, now: Date = new Date()): FieldRefusal | null {
  const window = readForecastWindow(knownOnly(config, ['date', 'hours']), now);
  if (window.ok || window.reason === 'range') return null;
  return window.reason === 'hours'
    ? { field: 'hours', key: 'flow.error.weatherHours', value: window.value }
    : { field: 'date', key: 'flow.error.weatherDate', value: window.value };
}

export function badCurrencyCode(raw: string | undefined): boolean {
  const text = (raw ?? '').trim();
  return text !== '' && !HAS_VAR.test(text) && !/^[A-Za-z]{3}$/.test(text);
}

export function badForexAmount(raw: string | undefined): boolean {
  const text = (raw ?? '').trim();
  return text !== '' && !HAS_VAR.test(text) && !Number.isFinite(Number(text));
}

export function sameCurrency(base: string | undefined, target: string | undefined): boolean {
  const a = (base ?? '').trim();
  const b = (target ?? '').trim();
  return a !== '' && !HAS_VAR.test(a) && a.toUpperCase() === b.toUpperCase();
}
