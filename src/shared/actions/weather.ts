import { FORECAST_MAX_SPAN_DAYS, readForecastWindow } from '../lookupDateWindows';
import { hasReference } from './read';
import type { ActionDef, ActionIssue } from './types';

const DATED_OUTPUTS = ['high', 'low', 'rainChance', 'condition', 'precipitation', 'isFailed'] as const;
const CURRENT_OUTPUTS = ['temp', 'condition', 'high', 'low', 'isFailed'] as const;

export const WEATHER_ACTION = {
  type: 'weather',
  params: [
    {
      key: 'location',
      type: { kind: 'text' },
      required: true,
      model: 'place name, e.g. "Tokyo" or "Paris, France"',
      labelKey: 'flow.skill.weather.location',
    },
    {
      key: 'units',
      type: { kind: 'enum', values: ['metric', 'imperial'], fallback: 'metric' },
      model: '"metric" (°C, km/h, mm) | "imperial" (°F, mph, inch)',
      labelKey: 'flow.skill.weather.units',
    },
    {
      key: 'date',
      type: { kind: 'text' },
      model: 'blank = now; a day "YYYY-MM-DD", "tomorrow" or "+N" (days from today), or a span "A..B"',
      labelKey: 'flow.skill.weather.date',
    },
    {
      key: 'hours',
      type: { kind: 'text' },
      model: 'optional local hour window for each day, e.g. "13-18" (inclusive, 0-23); alone = today',
      labelKey: 'flow.skill.weather.hours',
    },
  ],
  check(config: Readonly<Record<string, string>>): ActionIssue[] {
    const settled = (raw: string | undefined) => (hasReference(raw ?? '') ? '' : raw ?? '');
    const now = new Date();
    const issues: ActionIssue[] = [];
    const hours = settled(config.hours);
    const hoursRead = readForecastWindow({ date: '', hours }, now);
    if (!hoursRead.ok && hoursRead.reason === 'hours') {
      issues.push({ key: 'hours', code: 'weatherHours', problem: 'not an hour window like "13-18" (0-23, start <= end)' });
    }
    const dateRead = readForecastWindow({ date: settled(config.date), hours: '' }, now);
    if (!dateRead.ok && dateRead.reason === 'date') {
      issues.push({ key: 'date', code: 'weatherDate', problem: `not a day or span this step reads (at most ${FORECAST_MAX_SPAN_DAYS} days)` });
    }
    return issues;
  },
  outputs(config: Readonly<Record<string, string>>): readonly string[] {
    const dated = (config.date ?? '').trim() || (config.hours ?? '').trim();
    return dated ? DATED_OUTPUTS : CURRENT_OUTPUTS;
  },
} as const satisfies ActionDef;
