import type { FlowDefinition, FlowVariable, TriggerConfig, TriggerType } from '../../../../shared/types';
import { comboLabel } from '../../../../shared/shortcuts';
import { computerIsMac } from '../../utils/computerPlatform';
import { foldEntries, quoteHit, type FoldedEntry, type RowMatch } from './outline/outlineModel';
import { stepSearchText, type StepSearchEntry, type StepSummaryContext } from './stepSummary';
import { searchTerms, termRanges, termsIn } from '../../utils/searchTerms';

export type FindSection = 'name' | 'trigger' | 'settings';

export type FindTarget = { section: FindSection; stepId?: undefined } | { stepId: string; section?: undefined };

export interface FindPlace {
  target: FindTarget;
  index?: number;
  entries: readonly FoldedEntry[];
}

export interface PlaceMatch {
  place: FindPlace;
  match: RowMatch;
  stops: number;
}

export interface FindStop {
  target: FindTarget;
  nth: number;
}

export interface FlowFind {
  places: PlaceMatch[];
  stops: FindStop[];
  best: PlaceMatch | null;
}

export function sameTarget(a: FindTarget, b: FindTarget): boolean {
  return a.section === b.section && a.stepId === b.stepId;
}

const TRIGGER_FIELDS: Partial<Record<TriggerType, readonly (keyof TriggerConfig)[]>> = {
  bot: ['botCommand', 'botCommandDescription', 'botInputVariable'],
  chat: ['chatCommand', 'chatCommandDescription', 'chatInputVariable'],
  file: ['watchFolder', 'watchPattern'],
  message: ['messageKeyword'],
};

function shownOf(trigger: TriggerConfig): (string | undefined)[] {
  if (trigger.type === 'cron') return [trigger.cronExpression];
  if (trigger.type !== 'hotkey' || !trigger.keys) return [];
  const keys = comboLabel(trigger.keys, computerIsMac);
  return [...new Set([keys, keys.replaceAll(' ', '')])];
}

function text(field: StepSearchEntry['field'], value: unknown, meta = false): StepSearchEntry[] {
  return typeof value === 'string' && value.trim() ? [{ field, text: value, excerpt: true, ...(meta ? { meta } : {}) }] : [];
}

function triggerEntries(flow: FlowDefinition, t: (key: string) => string): StepSearchEntry[] {
  return [flow.trigger, ...(flow.extraTriggers ?? [])].flatMap((trigger) => {
    if (!trigger?.type) return [];
    return [
      ...(TRIGGER_FIELDS[trigger.type] ?? []).flatMap((key) => text('setting', trigger[key])),
      ...shownOf(trigger).flatMap((shown) => text('setting', shown, true)),
      ...text('type', `${t(`flow.trigger.${trigger.type}`)} ${trigger.type}`, true),
    ];
  });
}

function settingEntries(variables: readonly FlowVariable[]): StepSearchEntry[] {
  return variables.flatMap((variable) => {
    const label = text('setting', variable.label, true);
    if (variable.type === 'chat' || variable.type === 'lineChat') return label;
    if (variable.type === 'select') {
      return [...label, ...text('setting', variable.options?.find((option) => option.value === variable.value)?.label, true)];
    }
    return [...label, ...text('setting', variable.value)];
  });
}

export function flowPlaces(flow: FlowDefinition, ctx: Omit<StepSummaryContext, 'index'>): FindPlace[] {
  return [
    { target: { section: 'name' }, entries: foldEntries([...text('name', flow.name), ...text('description', flow.description)]) },
    { target: { section: 'trigger' }, entries: foldEntries(triggerEntries(flow, ctx.t)) },
    { target: { section: 'settings' }, entries: foldEntries(settingEntries(flow.variables ?? [])) },
    ...flow.steps.map((step, index) => ({
      target: { stepId: step.id },
      index,
      entries: foldEntries(stepSearchText(step, { ...ctx, index })),
    })),
  ];
}

function coverage(place: FindPlace, terms: readonly string[]): number {
  return terms.filter((term) => place.entries.some((entry) => entry.folded.includes(term))).length;
}

function stopsIn(place: FindPlace, terms: readonly string[]): number {
  const count = place.entries
    .filter((entry) => !entry.meta)
    .reduce((sum, entry) => sum + termRanges(entry.text, terms, entry.folded).length, 0);
  return Math.max(1, count);
}

function rank(place: FindPlace, terms: readonly string[]): number {
  if (place.target.section === 'name') return 1;
  return place.entries.some((entry) => !entry.meta && termsIn(entry.folded, terms) > 0) ? 0 : 2;
}

export function findInFlow(places: readonly FindPlace[], query: string): FlowFind {
  const terms = searchTerms(query);
  const none: FlowFind = { places: [], stops: [], best: null };
  if (terms.length === 0) return none;
  const covered = places.map((place) => coverage(place, terms));
  const whole = covered.some((count) => count === terms.length);
  if (!whole && !terms.every((term) => places.some((place) => place.entries.some((entry) => entry.folded.includes(term))))) return none;
  const found: { match: PlaceMatch; covered: number; rank: number; order: number }[] = [];
  places.forEach((place, order) => {
    if (whole ? covered[order] < terms.length : covered[order] === 0) return;
    const match = quoteHit(place.entries, terms);
    if (match) found.push({ match: { place, match, stops: stopsIn(place, terms) }, covered: covered[order], rank: rank(place, terms), order });
  });
  const best = [...found].sort((a, b) => b.covered - a.covered || a.rank - b.rank || a.order - b.order)[0];
  return {
    places: found.map((each) => each.match),
    stops: found.flatMap(({ match }) => Array.from({ length: match.stops }, (_, nth) => ({ target: match.place.target, nth }))),
    best: best?.match ?? null,
  };
}
