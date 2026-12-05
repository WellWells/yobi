import { Text } from '@mantine/core';
import type { FlowDefinition } from '../../../../shared/types';
import type { FindSection } from './flowFind';
import type { FlowSearchHit } from './flowSearch';
import { MATCH_FIELD_KEY, MatchExcerpt } from './outline/MatchExcerpt';
import { stepDisplayName } from './stepSummary';

interface FlowHitLineProps {
  flow: FlowDefinition;
  hit: FlowSearchHit;
  t: (key: string) => string;
  fz?: string;
}

export const SECTION_LABEL_KEY: Record<FindSection, string> = {
  name: 'flow.flowName',
  trigger: 'flow.trigger',
  settings: 'flow.variables',
};

export function hitHasLine(hit: FlowSearchHit): boolean {
  return !(hit.place.target.section === 'name' && hit.match.field === 'name');
}

export function FlowHitLine({ flow, hit, t, fz = 'var(--font-size-xs)' }: FlowHitLineProps) {
  const { place, match } = hit;
  const section = place.target.section;
  if (section) {
    if (!hitHasLine(hit)) return null;
    const label = t(section === 'name' ? MATCH_FIELD_KEY[match.field] : SECTION_LABEL_KEY[section]);
    return (
      <Text fz={fz} c="var(--text-muted)" lineClamp={1} style={{ wordBreak: 'break-all' }}>
        <MatchExcerpt match={match} label={label} t={t} fz={fz} />
      </Text>
    );
  }
  const step = flow.steps[place.index ?? -1];
  if (!step) return null;
  const quoted = match.field !== 'name' && match.field !== 'summary';
  return (
    <Text fz={fz} c="var(--text-muted)" lineClamp={1} style={{ wordBreak: 'break-all' }}>
      {`#${(place.index ?? 0) + 1} ${stepDisplayName(step, t)}`}
      {quoted && ' · '}
      {quoted && <MatchExcerpt match={match} label={t(MATCH_FIELD_KEY[match.field])} t={t} fz={fz} />}
    </Text>
  );
}
