import type { ActionDef } from './types';

export const DELAY_ACTION = {
  type: 'delay',
  params: [
    {
      key: 'delayMs',
      type: { kind: 'integer', min: 0, max: 3_600_000, fallback: 1_000, unit: 'ms' },
      model: 'milliseconds to wait',
      labelKey: 'flow.skill.delay.value',
    },
  ],
  formKeys: ['delayUnit'],
  retiredKeys: ['delayValue'],
} as const satisfies ActionDef;
