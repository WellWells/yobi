import type { MetricDomain, MetricOutcome } from '../../../../../../shared/types';

export const OUTCOME_COLORS: Record<MetricOutcome, string> = {
  success: 'var(--mantine-color-success)',
  failure: 'var(--mantine-color-error)',
  timeout: 'var(--mantine-color-warning)',
};

export const OUTCOME_TEXT: Record<MetricOutcome, string> = {
  success: 'var(--success-text)',
  failure: 'var(--error-text)',
  timeout: 'var(--warning-text)',
};

export const DOMAIN_COLORS: Record<MetricDomain, string> = {
  chat: 'var(--mantine-color-accent)',
  agent: 'color-mix(in srgb, var(--mantine-color-accent) 50%, transparent)',
  flow: 'var(--mantine-color-dimmed)',
};

export const TOKEN_COLORS = {
  input: 'var(--mantine-color-blue-5)',
  output: 'var(--mantine-color-violet-5)',
} as const;
