const UNIT_SECONDS = {
  second: 1,
  minute: 60,
  hour: 3_600,
  day: 86_400,
  week: 604_800,
  month: 2_629_800,
  year: 31_557_600,
} as const;
type AgeUnit = keyof typeof UNIT_SECONDS;
const UNITS = Object.keys(UNIT_SECONDS) as AgeUnit[];

const GROUPED_DIGITS = /\d(?:[\d.,'’\s  ]*\d)?/;

export function countOf(label: string): number | null {
  const digits = GROUPED_DIGITS.exec(label)?.[0].replace(/\D/g, '') ?? '';
  return digits ? Number(digits) : null;
}

function fold(text: string): string {
  return text.replace(/[\s  ]/g, '').toLowerCase();
}

const formatters = new Map<string, Intl.RelativeTimeFormat[]>();

function formattersFor(hl: string): Intl.RelativeTimeFormat[] {
  const known = formatters.get(hl);
  if (known) return known;
  let made: Intl.RelativeTimeFormat[];
  try {
    made = (['long', 'short'] as const).map((style) => new Intl.RelativeTimeFormat(hl, { numeric: 'always', style }));
  } catch {
    made = [];
  }
  formatters.set(hl, made);
  return made;
}

export function ageSecondsOf(label: string, hl: string): number | null {
  const count = countOf(label);
  if (count === null) return null;
  const folded = fold(label);
  for (const formatter of formattersFor(hl)) {
    const unit = UNITS.find((option) => folded.includes(fold(formatter.format(-count, option))));
    if (unit) return count * UNIT_SECONDS[unit];
  }
  return null;
}
