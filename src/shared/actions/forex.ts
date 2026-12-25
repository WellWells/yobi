import { readsAsDay, readsAsHistoryPeriod } from '../lookupDateWindows';
import { hasReference } from './read';
import type { ActionDef, ActionIssue } from './types';

const CURRENCY = /^[A-Za-z]{3}$/;

function literal(raw: string | undefined): string | null {
  const value = (raw ?? '').trim();
  return value === '' || hasReference(value) ? null : value;
}

export function marketHistoryOutputs(config: Readonly<Record<string, string>>): string[] {
  const date = (config.date ?? '').trim();
  if (!(config.period ?? '').trim() && !date) return [];
  return ['periodChangePct', 'endClose', ...(date ? ['dateClose'] : [])];
}

export const FOREX_ACTION = {
  type: 'forex',
  params: [
    {
      key: 'base',
      type: { kind: 'text', initial: 'USD' },
      required: true,
      model: 'base currency ISO code (e.g. USD)',
      labelKey: 'flow.skill.forex.base',
    },
    {
      key: 'target',
      type: { kind: 'text' },
      required: true,
      model: 'target currency ISO code (e.g. TWD)',
      labelKey: 'flow.skill.forex.target',
    },
    {
      key: 'amount',
      type: { kind: 'text' },
      model: 'optional amount of base to convert; blank = 1 (rate only)',
      labelKey: 'flow.skill.forex.amount',
    },
    {
      key: 'precision',
      type: { kind: 'integer', min: 0, max: 12, fallback: 4 },
      model: 'decimal places for rate/converted',
      labelKey: 'flow.skill.forex.precision',
    },
    {
      key: 'period',
      type: { kind: 'text' },
      model: 'optional history window, as for stock: "1mo", "3mo", "1y", "ytd", a start "YYYY-MM-DD", or "A..B"',
      labelKey: 'flow.skill.forex.period',
    },
    {
      key: 'date',
      type: { kind: 'text' },
      model: 'optional day to read the rate of (nearest trading day on or before it); without period, history runs from it to today',
      labelKey: 'flow.skill.forex.date',
    },
  ],
  check(config: Readonly<Record<string, string>>): ActionIssue[] {
    const issues: ActionIssue[] = [];
    for (const key of ['base', 'target'] as const) {
      const code = literal(config[key]);
      if (code !== null && !CURRENCY.test(code)) issues.push({ key, code: 'forexCode', problem: 'must be a three-letter ISO currency code like "USD"' });
    }
    const amount = literal(config.amount);
    if (amount !== null && !Number.isFinite(Number(amount))) issues.push({ key: 'amount', code: 'forexAmount', problem: 'must be a plain number like "1000" (no separators or units)' });
    const period = literal(config.period);
    if (period !== null && !readsAsHistoryPeriod(period)) issues.push({ key: 'period', code: 'marketPeriod', problem: 'must be "1mo", "3mo", "1y", "ytd", a day "YYYY-MM-DD", or "A..B"' });
    const date = literal(config.date);
    if (date !== null && !readsAsDay(date)) issues.push({ key: 'date', code: 'marketDate', problem: 'must be a day like "YYYY-MM-DD", "today" or "yesterday"' });
    return issues;
  },
  outputs(config: Readonly<Record<string, string>>): readonly string[] {
    return ['rate', 'converted', 'asOf', 'session', 'previousClose', 'changePct', ...marketHistoryOutputs(config), 'isFailed'];
  },
} as const satisfies ActionDef;
