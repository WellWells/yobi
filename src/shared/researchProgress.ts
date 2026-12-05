export type ResearchPhaseId = 'plan' | 'search' | 'read' | 'summarize' | 'analyze' | 'review' | 'write';

export type ResearchPhaseStatus = 'pending' | 'running' | 'done' | 'failed';

export interface ResearchPhase {
  id: ResearchPhaseId;
  status: ResearchPhaseStatus;
  queries?: string[];
  hits?: number;
  done?: number;
  total?: number;
  failed?: number;
  failedHosts?: string[];
  dropped?: number;
}

export type ResearchResultState = 'read' | 'unreadable' | 'used';

export interface ResearchResult {
  title: string;
  url: string;
  date?: string;
  state?: ResearchResultState;
}

export interface ResearchSearch {
  query: string;
  results: ResearchResult[];
  refused?: true;
}

export interface ResearchProgress {
  phases: ResearchPhase[];
  sources?: number;
  searches?: ResearchSearch[];
}

export const RESEARCH_PHASE_ORDER: readonly ResearchPhaseId[] = ['plan', 'search', 'read', 'summarize', 'analyze', 'review', 'write'];

const PHASE_WEIGHT: Record<ResearchPhaseId, number> = { plan: 5, search: 5, read: 35, summarize: 35, analyze: 35, review: 15, write: 20 };

export interface ResearchFraction {
  value: number;
  indeterminate: boolean;
}

export function researchFraction(progress: ResearchProgress): ResearchFraction {
  const total = progress.phases.reduce((sum, phase) => sum + PHASE_WEIGHT[phase.id], 0);
  if (total === 0) return { value: 0, indeterminate: true };
  let value = 0;
  let indeterminate = false;
  for (const phase of progress.phases) {
    const share = (PHASE_WEIGHT[phase.id] / total) * 100;
    if (phase.status === 'done' || phase.status === 'failed') {
      value += share;
    } else if (phase.status === 'running') {
      if (phase.total) value += share * Math.min(phase.done ?? 0, phase.total) / phase.total;
      else indeterminate = true;
    }
  }
  return { value: Math.round(value), indeterminate };
}

export function researchFailed(progress: ResearchProgress): boolean {
  return progress.phases.some((phase) => phase.status === 'failed');
}

export function researchPhase(progress: ResearchProgress, id: ResearchPhaseId): ResearchPhase | undefined {
  return progress.phases.find((phase) => phase.id === id);
}
