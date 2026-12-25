import { IF_OPERATORS, ifNeedsRight, ifOperatorOf, isNumericIf, plainNumber } from '../ifCondition';
import { hasReference } from './read';
import type { ActionDef, ActionIssue } from './types';

function notANumber(raw: string | undefined): boolean {
  const value = (raw ?? '').trim();
  return value !== '' && !hasReference(value) && plainNumber(value) === null;
}

export const IF_ACTION = {
  type: 'if',
  params: [
    {
      key: 'left',
      type: { kind: 'text' },
      required: true,
      model: 'left value; may embed {{variables}}',
      labelKey: 'flow.skill.if.left',
    },
    {
      key: 'operator',
      type: { kind: 'enum', values: IF_OPERATORS, fallback: 'is_true' },
      required: true,
      model: `${IF_OPERATORS.map((operator) => `"${operator}"`).join('|')}. *_than, at_*: bare numbers only`,
      labelKey: 'flow.skill.if.operator',
    },
    {
      key: 'right',
      type: { kind: 'text' },
      model: 'compared value',
      labelKey: 'flow.skill.if.right',
    },
  ],
  check(config: Readonly<Record<string, string>>): ActionIssue[] {
    const operator = ifOperatorOf(config.operator);
    if (!ifNeedsRight(operator)) return [];
    const issues: ActionIssue[] = [];
    if (isNumericIf(operator)) {
      if (notANumber(config.left)) issues.push({ key: 'left', code: 'ifLeftNumber', problem: 'must be a bare number (or a {{variable}}) to be compared' });
      if (notANumber(config.right)) issues.push({ key: 'right', code: 'ifRightNumber', problem: 'must be a bare number (or a {{variable}}) to be compared' });
      if ((config.right ?? '').trim() === '') issues.push({ key: 'right', code: 'ifRightEmpty', problem: 'needs a value to compare with for this operator' });
      return issues;
    }
    if ((config.right ?? '').trim() === '') issues.push({ key: 'right', code: 'ifRightEmpty', problem: 'needs a value to compare with for this operator' });
    return issues;
  },
} as const satisfies ActionDef;
