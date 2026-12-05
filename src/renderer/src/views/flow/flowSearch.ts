import type { FlowDefinition } from '../../../../shared/types';
import { findInFlow, flowPlaces, type FindPlace, type PlaceMatch } from './flowFind';
import type { StepSummaryContext } from './stepSummary';

export interface FlowSearchIndex {
  places: readonly FindPlace[];
}

export type FlowSearchHit = PlaceMatch;

export function indexFlow(flow: FlowDefinition, ctx: Omit<StepSummaryContext, 'index'>): FlowSearchIndex {
  return { places: flowPlaces(flow, ctx) };
}

export function flowHit(index: FlowSearchIndex, query: string): FlowSearchHit | null {
  return findInFlow(index.places, query).best;
}

export function searchFlows(
  flows: readonly FlowDefinition[],
  indexes: ReadonlyMap<string, FlowSearchIndex>,
  query: string,
): Map<string, FlowSearchHit> {
  const hits = new Map<string, FlowSearchHit>();
  for (const flow of flows) {
    const index = indexes.get(flow.id);
    const hit = index ? flowHit(index, query) : null;
    if (hit) hits.set(flow.id, hit);
  }
  return hits;
}
