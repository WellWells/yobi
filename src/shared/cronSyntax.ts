interface FieldSpec {
  min: number;
  max: number;
  names?: readonly string[];
  nameBase?: number;
}

const MONTH_NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;
const MONTH_LONG = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'] as const;
const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const DAY_LONG = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

const SECOND: FieldSpec = { min: 0, max: 59 };
const MINUTE: FieldSpec = { min: 0, max: 59 };
const HOUR: FieldSpec = { min: 0, max: 23 };
const DAY_OF_MONTH: FieldSpec = { min: 1, max: 31 };
const MONTH: FieldSpec = { min: 1, max: 12, names: [...MONTH_NAMES, ...MONTH_LONG], nameBase: 1 };
const DAY_OF_WEEK: FieldSpec = { min: 0, max: 7, names: [...DAY_NAMES, ...DAY_LONG], nameBase: 0 };

const MAX_DAYS = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const DAY_OF_MONTH_SPECIAL = /^(L|LW|([1-9]|[12]\d|3[01])W|L-([1-9]|[12]\d|30))$/i;
const DAY_OF_WEEK_SPECIAL = /^([0-7]L|[0-7]#[1-5])$/i;

function valueOf(text: string, spec: FieldSpec): number | null {
  if (/^\d{1,2}$/.test(text)) {
    const value = Number(text);
    return value >= spec.min && value <= spec.max ? value : null;
  }
  const index = spec.names?.indexOf(text.toLowerCase()) ?? -1;
  if (index < 0) return null;
  const count = (spec.names?.length ?? 0) / 2;
  return (index % count) + (spec.nameBase ?? 0);
}

function expandPart(part: string, spec: FieldSpec): number[] | null {
  const [range, stepText, extra] = part.split('/');
  if (extra !== undefined) return null;
  let step = 1;
  if (stepText !== undefined) {
    if (!/^\d{1,2}$/.test(stepText)) return null;
    step = Number(stepText);
    if (step < 1 || step > spec.max) return null;
  }
  let from: number | null;
  let to: number | null;
  if (range === '*') {
    from = spec.min;
    to = spec.max;
  } else {
    const bounds = range.split('-');
    if (bounds.length > 2) return null;
    from = valueOf(bounds[0], spec);
    to = bounds.length === 2 ? valueOf(bounds[1], spec) : from;
    if (bounds.length === 1 && stepText !== undefined) return null;
  }
  if (from === null || to === null || from > to) return null;
  const values: number[] = [];
  for (let value = from; value <= to; value += step) values.push(value);
  return values;
}

function expandField(field: string, spec: FieldSpec, special?: RegExp): number[] | 'special' | null {
  const values: number[] = [];
  let hasSpecial = false;
  for (const part of field.split(',')) {
    if (special?.test(part)) {
      hasSpecial = true;
      continue;
    }
    const expanded = expandPart(part, spec);
    if (!expanded) return null;
    values.push(...expanded);
  }
  return hasSpecial ? 'special' : values;
}

export function isSchedulableCron(expression: string): boolean {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5 && fields.length !== 6) return false;
  const [second, minute, hour, dayOfMonth, month, dayOfWeek] = fields.length === 6 ? fields : ['0', ...fields];
  if (!expandField(second, SECOND) || !expandField(minute, MINUTE) || !expandField(hour, HOUR)) return false;
  const days = expandField(dayOfMonth, DAY_OF_MONTH, DAY_OF_MONTH_SPECIAL);
  const months = expandField(month, MONTH);
  if (!days || !months || !expandField(dayOfWeek, DAY_OF_WEEK, DAY_OF_WEEK_SPECIAL)) return false;
  if (days === 'special' || months === 'special') return true;
  return months.some((m) => days.some((d) => d <= MAX_DAYS[m]));
}
