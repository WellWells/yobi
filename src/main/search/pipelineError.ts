import { SEARCH_BLOCKED_KEY } from './blocked';

export class SearchPipelineError extends Error {
  readonly i18nKey: string;

  constructor(i18nKey: string, fallback: string) {
    super(fallback);
    this.i18nKey = i18nKey;
  }
}

export function enginesBlockedError(): SearchPipelineError {
  return new SearchPipelineError(
    SEARCH_BLOCKED_KEY,
    'Every search engine is temporarily refusing requests (human verification or rate limit) — try again in a few minutes',
  );
}
