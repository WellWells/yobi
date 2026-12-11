import React from 'react';
import { SimpleGrid, Stack, Text } from '@mantine/core';
import { AppTextInput } from '../../../components/AppTextInput';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { StatusLine } from '../../../components/StatusLine';
import { IF_OPERATORS, ifNeedsRight, ifOperatorOf, isNumericIf, plainNumber, type IfOperator } from '../../../../../shared/ifCondition';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import type { SkillConfigProps } from './types';
import { ifFacts, useStepFacts, type IfFacts } from './controlFacts';

const SIDE_BY_SIDE_FROM = '640px';
const NO_FACTS: IfFacts = { from: 0, to: 0, count: -1 };

function rangeHint(facts: IfFacts, t: (k: string) => string): string {
  if (facts.count < 0) return t('flow.skill.if.hint');
  if (facts.count === 0) return t('flow.skill.if.range.empty');
  if (facts.count === 1) return fillTemplate(t('flow.skill.if.range.one'), { step: `#${facts.from}` });
  return fillTemplate(t('flow.skill.if.range.many'), { from: `#${facts.from}`, to: `#${facts.to}`, count: String(facts.count) });
}

function rightProblem(operator: IfOperator, right: string, t: (k: string) => string): string | null {
  if (isNumericIf(operator)) {
    return plainNumber(right) === null && !right.includes('{{') ? t('flow.skill.if.right.notNumber') : null;
  }
  return ifNeedsRight(operator) && right.trim() === '' ? t(`flow.skill.if.right.empty.${operator}`) : null;
}

export const IfConfig: React.FC<SkillConfigProps> = ({ step, onChange, t, flowId }) => {
  const operator = ifOperatorOf(step.config.operator);
  const showRight = ifNeedsRight(operator);
  const left = step.config.left ?? '';
  const right = step.config.right ?? '';
  const facts = useStepFacts(flowId, step.id, ifFacts, NO_FACTS);

  const rightWarning = rightProblem(operator, right, t);

  return (
    <Stack gap="xs">
      <Stack gap={4}>
        <AppTextInput
          label={t('flow.skill.if.left')}
          placeholder={t('flow.skill.if.left.placeholder')}
          value={left}
          onChange={(e) => onChange({ ...step.config, left: e.currentTarget.value })}
          size="sm"
        />
        {left.trim() === '' && <StatusLine tone="warning">{t('flow.skill.if.left.empty')}</StatusLine>}
      </Stack>
      <SimpleGrid type="container" cols={{ base: 1, [SIDE_BY_SIDE_FROM]: showRight ? 2 : 1 }} spacing="xs" verticalSpacing="xs">
        <SelectDropdown
          label={t('flow.skill.if.operator')}
          description={showRight ? undefined : t('flow.skill.if.operator.listHint')}
          options={IF_OPERATORS.map((op) => ({ value: op, label: t(`flow.skill.if.option.${op}`) }))}
          value={operator}
          onChange={(value) => onChange({ ...step.config, operator: value })}
          size="sm"
        />
        {}
        {showRight && (
          <Stack gap={4}>
            <AppTextInput
              label={t('flow.skill.if.right')}
              description={t(isNumericIf(operator) ? 'flow.skill.if.right.numberHint' : 'flow.skill.if.right.hint')}
              placeholder={t('flow.skill.if.right.placeholder')}
              value={right}
              onChange={(e) => onChange({ ...step.config, right: e.currentTarget.value })}
              size="sm"
            />
            {rightWarning && <StatusLine tone="warning">{rightWarning}</StatusLine>}
          </Stack>
        )}
      </SimpleGrid>
      <Text fz="xs" c="var(--text-muted)" data-if-range="">{rangeHint(facts, t)}</Text>
    </Stack>
  );
};
