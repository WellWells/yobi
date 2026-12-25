import { SEARCH_BLOCKED_KEY } from './blocked';

export class SearchPipelineError extends Error {
  readonly i18nKey: string;

  constructor(i18nKey: string, fallback: string) {
    super(fallback);
    this.i18nKey = i18nKey;
  }
}

function enginesBlockedError(): SearchPipelineError {
  return new SearchPipelineError(
    SEARCH_BLOCKED_KEY,
    'Every search engine is temporarily refusing requests (human verification or rate limit) — try again in a few minutes',
  );
}

export interface QueryCount {
  asked: number;
  answered: number;
  refused: number;
}

export function whyNothingFound({ asked, answered, refused }: QueryCount): SearchPipelineError | null {
  if (asked > 0 && refused === asked) return enginesBlockedError();
  return answered === 0 ? enginesUnreachableError() : null;
}

function enginesUnreachableError(): SearchPipelineError {
  return new SearchPipelineError('search.error.unreachable', 'No search engine answered any query');
}
