import { Text } from '@mantine/core';
import type { RowMatch } from './outlineModel';

export const MATCH_FIELD_KEY: Record<RowMatch['field'], string> = {
  name: 'flow.outline.match.name',
  type: 'flow.outline.match.type',
  output: 'flow.outline.match.output',
  summary: 'flow.outline.match.summary',
  prompt: 'flow.outline.match.prompt',
  code: 'flow.outline.match.code',
  url: 'flow.outline.match.url',
  message: 'flow.outline.match.message',
  setting: 'flow.outline.match.settings',
  description: 'common.description',
};

interface MatchExcerptProps {
  match: RowMatch;
  label?: string;
  t: (key: string) => string;
  fz?: number | string;
}

export function MatchExcerpt({ match, label, t, fz = 12 }: MatchExcerptProps) {
  return (
    <>
      {label}
      {label && match.hit && t('flow.outline.match.separator')}
      {match.before}
      {match.hit && <Text component="span" fz={fz} fw={700} c="var(--mantine-color-default-color)">{match.hit}</Text>}
      {match.after}
    </>
  );
}
