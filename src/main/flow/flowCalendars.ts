import type { CalendarLookup } from '../calendar/calendarStore';
import type { FlowDefinition } from '../../shared/types';

export interface CalendarIssue {
  index: number;
  kind: 'unknown' | 'ambiguous';
  name: string;
}

export function resolveFlowCalendars(
  flow: FlowDefinition,
  find: (ref: string) => CalendarLookup,
  only?: ReadonlySet<number>,
  complete = true,
): { flow: FlowDefinition; issues: CalendarIssue[] } {
  const issues: CalendarIssue[] = [];
  let changed = false;
  const steps = flow.steps.map((step, index) => {
    if (step.type !== 'calendar' || (only && !only.has(index))) return step;
    const ref = (step.config.calendar ?? '').trim();
    if (!ref || ref.includes('{{')) return step;
    const lookup = find(ref);
    if (lookup.kind === 'ambiguous' || (complete && lookup.kind === 'unknown')) {
      issues.push({ index, kind: lookup.kind, name: ref });
      return step;
    }
    if (!complete || lookup.kind !== 'found' || lookup.calendars.length !== 1) return step;
    const id = lookup.calendars[0]!.id;
    if (id === ref) return step;
    changed = true;
    return { ...step, config: { ...step.config, calendar: id } };
  });
  return { flow: changed ? { ...flow, steps } : flow, issues };
}

function namesCalendar(flow: FlowDefinition, only?: ReadonlySet<number>): boolean {
  return flow.steps.some((step, index) => {
    const ref = (step.config.calendar ?? '').trim();
    return step.type === 'calendar' && (!only || only.has(index)) && ref !== '' && !ref.includes('{{');
  });
}

export async function settleFlowCalendars(
  flow: FlowDefinition,
  given?: (ref: string) => CalendarLookup,
  only?: ReadonlySet<number>,
): Promise<{ flow: FlowDefinition; issues: CalendarIssue[] }> {
  if (!namesCalendar(flow, only)) return { flow, issues: [] };
  if (given) return resolveFlowCalendars(flow, given, only);
  const [{ calendarFreshness }, { findCalendar }] = await Promise.all([
    import('../calendar/calendarFreshness'),
    import('../calendar/calendarStore'),
  ]);
  const outOfDate = await calendarFreshness().freshen().catch(() => null);
  return resolveFlowCalendars(flow, findCalendar, only, outOfDate !== null && outOfDate.length === 0);
}
