import { useCallback } from 'react';
import type { FlowDefinition, SkillInstance } from '../../../../../shared/types';
import { useFlowOutlineStore, type FindAt } from '../../../store/useFlowOutlineStore';
import { useFlowStore } from '../../../store/useFlowStore';
import { useI18nStore } from '../../../store/i18nStore';
import { useMcpStore } from '../../../store/useMcpStore';
import { findInFlow, flowPlaces, sameTarget, type FindStop, type FindTarget } from '../flowFind';
import { ATOMIC_STEPS } from '../stepLabelRules';
import type { StepSummaryContext } from '../stepSummary';
import { useNamedModels } from '../useNamedModels';
import { locateSection, locateStep, type LocateOptions } from './locateStep';
import { outlineRows, type OutlineRow } from './outlineModel';
import { summaryContext } from './rowText';

export interface FindCursor {
  on: number;
  next: number;
}

const SECTION_ORDER = { name: 0, trigger: 1, settings: 2 } as const;

function placeOrder(position: ReadonlyMap<string, number>, target: FindTarget): number {
  if (target.section) return SECTION_ORDER[target.section];
  const index = position.get(target.stepId);
  return index === undefined ? -1 : Object.keys(SECTION_ORDER).length + index;
}

export function findCursor(stops: readonly FindStop[], at: FindAt | null, steps: readonly SkillInstance[]): FindCursor {
  if (!at) return { on: -1, next: 0 };
  const left = stops.filter((stop) => sameTarget(stop.target, at.target)).length;
  if (at.of === undefined || left >= at.of) {
    const on = stops.findIndex((stop) => sameTarget(stop.target, at.target) && stop.nth === at.nth);
    if (on >= 0) return { on, next: on + 1 };
  }
  const position = new Map(steps.map((step, index) => [step.id, index]));
  const order = placeOrder(position, at.target);
  if (order < 0) return { on: -1, next: 0 };
  const next = stops.findIndex((stop) => {
    const there = placeOrder(position, stop.target);
    return there > order || (there === order && stop.nth >= at.nth);
  });
  return { on: -1, next: next < 0 ? stops.length : next };
}

export function stopFrom(stops: readonly FindStop[], cursor: FindCursor, delta: 1 | -1): FindStop | undefined {
  if (stops.length === 0) return undefined;
  const from = delta > 0 ? cursor.next : (cursor.on >= 0 ? cursor.on : cursor.next) - 1;
  return stops[((from % stops.length) + stops.length) % stops.length];
}

export function showStep(flowId: string, row: OutlineRow, options: Omit<LocateOptions, 'expand'>): void {
  const outline = useFlowOutlineStore.getState();
  outline.select(flowId, row.step.id);
  outline.unfold(flowId, row.ancestors);
  outline.openGuardsOf(flowId, row.ancestors);
  locateStep(row.step.id, { expand: !ATOMIC_STEPS.includes(row.step.type), ...options });
}

export function landOnStop(flow: FlowDefinition, stop: FindStop, words: string, focus: boolean, stops: readonly FindStop[]): void {
  const of = stops.filter((each) => sameTarget(each.target, stop.target)).length;
  useFlowOutlineStore.getState().setSearchAt(flow.id, { ...stop, of });
  if (stop.target.section) {
    locateSection(stop.target.section, { focus, find: words, nth: stop.nth });
    return;
  }
  const { stepId } = stop.target;
  const row = outlineRows(flow.steps).find((each) => each.step.id === stepId);
  if (row) showStep(flow.id, row, { focus, find: words, nth: stop.nth });
}

export function moveFind(flow: FlowDefinition, ctx: Omit<StepSummaryContext, 'index'>, delta: 1 | -1): boolean {
  const { search } = useFlowOutlineStore.getState();
  if (search?.flowId !== flow.id) return false;
  const words = search.query.trim();
  if (!words) return false;
  const { stops } = findInFlow(flowPlaces(flow, ctx), words);
  const stop = stopFrom(stops, findCursor(stops, search.at, flow.steps), delta);
  if (!stop) return false;
  landOnStop(flow, stop, words, true, stops);
  return true;
}

export function useFindMove(flowId: string, t: (key: string) => string): (delta: 1 | -1) => boolean {
  const models = useNamedModels();
  const locale = useI18nStore((s) => s.locale);
  return useCallback((delta) => {
    const flow = useFlowStore.getState().flows.find((each) => each.id === flowId);
    return flow ? moveFind(flow, summaryContext(flow, t, models, locale, null, useMcpStore.getState().servers), delta) : false;
  }, [flowId, t, models, locale]);
}
