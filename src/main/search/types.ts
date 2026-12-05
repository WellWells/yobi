export type TemporalFilter = 'day' | 'week' | 'month' | 'none';

export const MAX_PLAN_QUERIES = 3;

export interface QueryPlan {
  temporal: TemporalFilter;
  queries: string[];
  resolved?: string;
}

export interface SerpHit {
  title: string;
  url: string;
  snippet?: string;
  date?: string;
  alternates?: string[];
}

export interface SourceDoc {
  id: number;
  title: string;
  url: string;
  text: string;
  publishedAt?: string;
  summaryOnly?: true;
}

export interface SearchAsker {
  words: string;
  history: string;
  uiLanguage?: boolean;
  part?: boolean;
}

export interface SearchOutcome {
  answer: string;
  sources: SourceDoc[];
  partiallyBlocked?: boolean;
}
