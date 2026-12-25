import { searchSourceList, SearchPipelineError } from '../../search';
import { parseRecent } from '../../search/types';
import { SEARCH_BLOCKED_KEY, SearchBlockedError } from '../../search/blocked';
import { t } from '../../i18n';
import { sendLog } from '../../helpers';
import { searchSnapshot } from '../../search/researchProgress';
import { FlowAbortError } from '../runtime';
import { FlowUserError } from '../userError';
import type { FlowExecutorDeps } from '../types';
import { askerLocale, askerStrings } from '../../askerLanguage';

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 10;

export async function execSearch(
  skillConfig: Record<string, string>,
  deps?: Pick<FlowExecutorDeps, 'onResearchProgress'>,
): Promise<string> {
  const query = (skillConfig.query ?? '').trim();
  if (!query) throw new FlowUserError('flow.error.requiredSearchQuery', {}, 'The search step has nothing to search for');

  const parsed = Number.parseInt(skillConfig.limit ?? '', 10);
  const limit = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), MAX_LIMIT) : DEFAULT_LIMIT;

  sendLog(`🔎 [Flow] Search step — "${query}" (limit ${limit})`);
  try {
    const hits = await searchSourceList(query, askerLocale(), limit, parseRecent(skillConfig.recent));
    sendLog(`🔎 [Flow] Search: ${hits.length} result(s)`);
    deps?.onResearchProgress?.(searchSnapshot(query, hits, false));
    return JSON.stringify(hits.map((hit) => ({ title: hit.title, link: hit.url, snippet: hit.snippet ?? '' })));
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    const message = err instanceof SearchPipelineError
      ? t(askerStrings(), err.i18nKey)
      : err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Flow] Search failed: ${message}`);
    deps?.onResearchProgress?.(searchSnapshot(query, [], true));
    if (err instanceof SearchPipelineError && err.i18nKey === SEARCH_BLOCKED_KEY) throw new SearchBlockedError(message);
    throw new Error(message);
  }
}
