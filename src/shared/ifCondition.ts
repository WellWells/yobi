export const IF_OPERATORS = [
  'is_true', 'is_false', 'equals', 'not_equals', 'greater_than', 'at_least', 'less_than', 'at_most', 'contains', 'is_empty',
] as const;

export type IfOperator = typeof IF_OPERATORS[number];

const WITHOUT_RIGHT: ReadonlySet<IfOperator> = new Set(['is_true', 'is_false', 'is_empty']);
const NUMERIC: ReadonlySet<IfOperator> = new Set(['greater_than', 'at_least', 'less_than', 'at_most']);

export function ifOperatorOf(raw: string | undefined): IfOperator {
  return IF_OPERATORS.find((operator) => operator === raw) ?? 'is_true';
}

export function ifNeedsRight(operator: IfOperator): boolean {
  return !WITHOUT_RIGHT.has(operator);
}

export function isNumericIf(operator: IfOperator): boolean {
  return NUMERIC.has(operator);
}

export function plainNumber(text: string): number | null {
  const trimmed = text.trim();
  const number = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed) ? Number(trimmed) : null;
  return number !== null && Number.isFinite(number) ? number : null;
}
