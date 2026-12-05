export const SEARCH_BLOCKED_KEY = 'search.error.enginesBlocked';

export const SEARCH_BLOCKED_OBSERVATION =
  'Web search is temporarily blocked — do not call research or search again in this run; answer from what you know and say so.';

export const SEARCH_PARTIAL_BLOCK_NOTE = 'some searches were blocked; fewer sources than usual.';

export const RESEARCH_FOREIGN_LANGUAGE_NOTE =
  'this answer is not in the ANSWER LANGUAGE — do not deliver it as is; write the answer yourself, in it.';

export class SearchBlockedError extends Error {
  readonly agentObservation = SEARCH_BLOCKED_OBSERVATION;

  constructor(localizedMessage: string) {
    super(localizedMessage);
    this.name = 'SearchBlockedError';
  }
}
