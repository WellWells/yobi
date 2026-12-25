import { isByokTargetUrl } from '../../shared/types';
import type { SearchMode } from '../../shared/types';
import { sendLog } from '../helpers';
import { planQuery } from './router';
import { planQueryLlm, planQueryWeb } from './planner';
import { searchWeb, SerpChallengeError } from './serp';
import { fuseRankings, hitKey } from './fuse';
import { SearchPipelineError, whyNothingFound } from './pipelineError';
import type { QueryCount } from './pipelineError';
import { runDeepResearch } from './deep';
import { harvest, selectTargets, HARVEST_SPARE_TARGETS } from './harvest';
import { rankHits, rankSourcesScored } from './rank';
import { postKey, rankByQuality } from './hitQuality';
import { throwIfStopped } from '../flow/stopSignal';
import { distinctQueries } from './queryNormalize';
import type { ScoredSource } from './rank';
import { extractRelevant } from './extract';
import { createDocumentMapper, mapConcurrency, mapDocuments } from './mapReduce';
import type { DocumentMapper, PageOutcome } from './mapReduce';
import {
  isLeanPromptProvider, quickSynthesisBudget, reserveForHistory, standardWebBudget, synthesisBudget, UNBOUNDED,
} from './budgets';
import type { SynthesisBudget } from './budgets';
import { charsPlusBreaks, utf8Len } from '../../shared/textBudget';
import { isFetchableWebUrl } from '../../shared/webUrl';
import { citationHost } from '../../shared/citations';
import { buildCitedPrompt, linkifyCitations, synthesize } from './synthesize';
import type { CitedPromptOptions } from './synthesize';
import { resendIfGeminiCapFell } from '../providers/geminiPromptTooLong';
import type { QueryPlan, SearchAsker, SearchOutcome, SerpHit, SourceDoc, TemporalFilter } from './types';
import type { ResearchPhaseId } from '../../shared/researchProgress';

export type { SearchAsker, SearchOutcome, SerpHit, SourceDoc } from './types';
export { buildSearchHistory } from './history';

export type SearchProgress =
  | { stage: 'outline'; phases: ResearchPhaseId[] }
  | { stage: 'planning'; queries: string[] }
  | { stage: 'results'; query: string; hits: SerpHit[]; refused: boolean }
  | { stage: 'searched'; hits: number }
  | { stage: 'fetching'; count: number }
  | { stage: 'read'; host: string; url: string }
  | { stage: 'readFailed'; host: string; url: string }
  | { stage: 'analyzing' }
  | { stage: 'summarizing'; total: number }
  | { stage: 'summarized'; outcome: PageOutcome }
  | { stage: 'synthesizing' }
  | { stage: 'finding'; total: number }
  | { stage: 'found' }
  | { stage: 'reviewing' }
  | { stage: 'followups'; questions: string[] }
  | { stage: 'followedUp' }
  | { stage: 'fetchingMore'; count: number };

export { SearchPipelineError } from './pipelineError';

const BYOK_MAX_SOURCES = 12;
const BYOK_MAP_MAX_SINGLE_KEY = 8;

function mapsInParallel(targetUrl: string): boolean {
  return mapConcurrency(targetUrl) > 1;
}
export const QUICK_MAX_SOURCES = 5;
export const WEB_STANDARD_MAX_SOURCES = 6;
export const SETTLE = { after: 3, graceMs: 2_500 } as const;
export const MAP_DECISION_PAGES = 3;
export const QUICK_SUMMARY_SOURCES = 8;
const MIN_SUMMARY_CHARS = 40;

function preview(text: string): string {
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

type PlannerChannel = 'byok' | 'web' | 'none';

function plannerChannel(targetUrl: string, mode: SearchMode, history: string, query: string, plannedQuestion: boolean): PlannerChannel {
  if (plannedQuestion && mode === 'quick' && !history) return 'none';
  if (isByokTargetUrl(targetUrl)) return 'byok';
  return history || (mode === 'standard' && query.length > 120) ? 'web' : 'none';
}

async function buildPlan(
  channel: PlannerChannel,
  query: string,
  targetUrl: string,
  locale: string,
  history: string,
  mode: SearchMode,
): Promise<QueryPlan> {
  if (channel === 'byok') return planQueryLlm(query, targetUrl, locale, history, mode === 'quick');
  if (channel === 'web') return planQueryWeb(query, targetUrl, locale, history);
  return planQuery(query);
}

async function runQueries(
  queries: string[],
  temporal: TemporalFilter,
  locale: string,
  onProgress?: (progress: SearchProgress) => void,
): Promise<{ hits: SerpHit[]; count: QueryCount }> {
  throwIfStopped();
  const distinct = distinctQueries(queries);
  const count: QueryCount = { asked: distinct.length, answered: 0, refused: 0 };
  if (distinct.length < queries.length) sendLog(`🔎 [Search] ${queries.length - distinct.length} near-duplicate query(ies) not sent`);
  const perQuery = await Promise.all(
    distinct.map((q, slot) => searchWeb(q, temporal, locale, slot).then((hits) => {
      count.answered += 1;
      onProgress?.({ stage: 'results', query: q, hits, refused: false });
      return hits;
    }, (err: unknown) => {
      if (err instanceof SerpChallengeError) {
        count.refused += 1;
        sendLog(`🔎 [Search] ${err.message}`);
      } else {
        sendLog(`🔎 [Search] query failed (${err instanceof Error ? err.message : String(err)})`);
      }
      onProgress?.({ stage: 'results', query: q, hits: [], refused: true });
      return [] as SerpHit[];
    })),
  );
  throwIfStopped();
  return { hits: fuseRankings(perQuery), count };
}

interface CollectedHits {
  hits: SerpHit[];
  partiallyBlocked: boolean;
}

async function collectHits(plan: QueryPlan, locale: string, onProgress?: (progress: SearchProgress) => void): Promise<CollectedHits> {
  const first = await runQueries(plan.queries, plan.temporal, locale, onProgress);
  if (first.hits.length > 0) return { hits: first.hits, partiallyBlocked: first.count.refused > 0 };
  const failure = whyNothingFound(first.count);
  if (failure) throw failure;
  if (plan.temporal === 'none') return { hits: [], partiallyBlocked: first.count.refused > 0 };

  sendLog(`🔎 [Search] the "${plan.temporal}" recency filter left no results — retrying without it`);
  const retry = await runQueries(plan.queries, 'none', locale, onProgress);
  const retryFailure = retry.hits.length === 0 ? whyNothingFound(retry.count) : null;
  if (retryFailure) throw retryFailure;
  return { hits: retry.hits, partiallyBlocked: retry.count.refused > 0 };
}

export async function searchSourceList(query: string, locale: string, limit: number, recent?: TemporalFilter): Promise<SerpHit[]> {
  const plan = { ...planQuery(query), ...(recent ? { temporal: recent } : {}) };
  sendLog(`🔎 [Search] list mode temporal=${plan.temporal} — "${preview(query)}"`);
  const { hits } = await collectHits(plan, locale);
  return selectTargets(rankHits(hits, [query, ...plan.queries].join('\n')), limit);
}

interface PackedSources {
  sources: SourceDoc[];
  repack: () => SourceDoc[];
}

async function buildSources(
  scored: ScoredSource[],
  query: string,
  plan: QueryPlan,
  targetUrl: string,
  locale: string,
  mapper: DocumentMapper | null,
  history: string,
  onProgress: ((progress: SearchProgress) => void) | undefined,
  given = false,
): Promise<PackedSources> {
  const budgetNow = (): SynthesisBudget => (given || isByokTargetUrl(targetUrl)
    ? reserveForHistory(synthesisBudget(targetUrl), history)
    : standardWebBudget(targetUrl, history));
  const budget = budgetNow();
  if (!isByokTargetUrl(targetUrl)) {
    const relevant = scored.map((entry) => entry.doc);
    const weighed = given ? relevant : relevant.slice(0, MAP_DECISION_PAGES);
    const rest = relevant.slice(weighed.length);
    const window = reserveForHistory(synthesisBudget(targetUrl), history);
    const mapped = overflowsBudget(weighed, window, given ? GIVEN_URLS_MAP_OVERFLOW_FACTOR : SEARCH_MAP_OVERFLOW_FACTOR)
      ? [...await mapOnWebProvider(weighed, query, targetUrl, locale, summaryReporter(onProgress, weighed.length)), ...rest]
      : relevant;
    const pack = (): SourceDoc[] => {
      const now = budgetNow();
      const sources = extractRelevant(mapped, plan.queries.join(' '), now);
      sendLog(`🔎 [Search] Extracted ${sources.length} sources (${describeUsage(sources, now, mapped)}) for single-shot synthesis`);
      return sources;
    };
    return { sources: pack(), repack: pack };
  }
  const relevant = scored.filter((entry, index) => index === 0 || entry.score > 0).map((entry) => entry.doc);
  const mapInputs = mapsInParallel(targetUrl) ? relevant : relevant.slice(0, BYOK_MAP_MAX_SINGLE_KEY);
  if (mapInputs.length < scored.length) {
    sendLog(`🔎 [Search] map input pruned ${scored.length} → ${mapInputs.length} (zero-relevance / single-key cap)`);
  }
  sendLog(mapper
    ? `🔎 [Search] Collecting ${mapInputs.length} summaries (started as pages arrived)...`
    : `🔎 [Search] Summarizing ${mapInputs.length} sources (${mapConcurrency(targetUrl)} at a time)...`);
  const onEach = summaryReporter(onProgress, mapInputs.length);
  const sources = fitToBudget(
    mapper
      ? await mapper.collect(mapInputs, onEach)
      : await mapDocuments(mapInputs, query, targetUrl, locale, onEach, given ? undefined : plan.queries.join('\n')),
    budget.bytes,
  );
  return { sources, repack: () => sources };
}

async function synthesizePacked(
  packed: PackedSources,
  targetUrl: string,
  prompt: (sources: SourceDoc[]) => string,
): Promise<{ raw: string; sources: SourceDoc[] }> {
  let sources = packed.sources;
  const raw = await resendIfGeminiCapFell(
    () => synthesize(prompt(sources), targetUrl),
    (cap) => {
      sendLog(`🔎 [Search] Gemini takes only ${cap} characters now — packing the sources again`);
      sources = packed.repack();
    },
  );
  return { raw, sources };
}

function summaryReporter(
  onProgress: ((progress: SearchProgress) => void) | undefined,
  total: number,
): ((outcome: PageOutcome) => void) | undefined {
  if (!onProgress) return undefined;
  onProgress({ stage: 'summarizing', total });
  return (outcome) => onProgress({ stage: 'summarized', outcome });
}

const SEARCH_MAP_OVERFLOW_FACTOR = 3;
const GIVEN_URLS_MAP_OVERFLOW_FACTOR = 1;

function overflowsBudget(docs: SourceDoc[], budget: SynthesisBudget, factor: number): boolean {
  if (budget.charsPlusBreaks !== UNBOUNDED) {
    const total = docs.reduce((sum, doc) => sum + charsPlusBreaks(doc.text), 0);
    if (total > budget.charsPlusBreaks * factor) return true;
  }
  if (budget.bytes !== UNBOUNDED) {
    const total = docs.reduce((sum, doc) => sum + utf8Len(doc.text), 0);
    if (total > budget.bytes * factor) return true;
  }
  return false;
}

async function mapOnWebProvider(
  docs: SourceDoc[],
  query: string,
  targetUrl: string,
  locale: string,
  onEach: ((outcome: PageOutcome) => void) | undefined,
): Promise<SourceDoc[]> {
  sendLog(`🔎 [Search] Sources overflow the prompt — summarizing ${docs.length} page(s) one at a time first...`);
  const mapped = await mapDocuments(docs, query, targetUrl, locale, onEach).catch((): SourceDoc[] => []);
  if (mapped.length === 0) {
    sendLog('🔎 [Search] map returned nothing — falling back to extraction over the raw sources');
    return docs;
  }
  return mapped;
}

export function resultSummaries(hits: readonly SerpHit[], read: readonly SourceDoc[], limit: number): SourceDoc[] {
  const identity = (url: string): string => postKey(url) ?? hitKey(url);
  const readKeys = new Set(read.map((doc) => identity(doc.url)));
  const seen = new Set<string>();
  const summaries: SourceDoc[] = [];
  for (const hit of hits) {
    const key = identity(hit.url);
    const snippet = hit.snippet?.trim() ?? '';
    if (readKeys.has(key) || seen.has(key) || snippet.length < MIN_SUMMARY_CHARS) continue;
    seen.add(key);
    summaries.push({ id: 0, title: hit.title, url: hit.url, text: snippet, summaryOnly: true, ...(hit.date ? { publishedAt: hit.date } : {}) });
    if (summaries.length >= limit) break;
  }
  return summaries;
}

function buildQuickSources(
  scored: ScoredSource[],
  summaries: SourceDoc[],
  plan: QueryPlan,
  targetUrl: string,
  history: string,
): SourceDoc[] {
  const budget = quickSynthesisBudget(targetUrl, history);
  const inputs = [...scored.map((entry) => entry.doc), ...summaries];
  const sources = extractRelevant(inputs, plan.queries.join(' '), budget);
  sendLog(`🔎 [Search] Quick mode packed ${sources.length} sources (${describeUsage(sources, budget, inputs)})`);
  return sources;
}

function describeUsage(sources: SourceDoc[], budget: SynthesisBudget, read: readonly SourceDoc[]): string {
  return `read ${read.reduce((sum, doc) => sum + doc.text.length, 0)} chars → ${describePacked(sources, budget)}`;
}

function describePacked(sources: SourceDoc[], budget: SynthesisBudget): string {
  const parts: string[] = [];
  if (budget.bytes !== UNBOUNDED) {
    parts.push(`${sources.reduce((sum, doc) => sum + utf8Len(doc.text), 0)}/${budget.bytes} bytes`);
  }
  if (budget.charsPlusBreaks !== UNBOUNDED) {
    parts.push(`${sources.reduce((sum, doc) => sum + charsPlusBreaks(doc.text), 0)}/${budget.charsPlusBreaks} chars+breaks`);
  }
  return parts.join(', ') || 'unbounded';
}

function fitToBudget(sources: SourceDoc[], budgetBytes: number): SourceDoc[] {
  const kept: SourceDoc[] = [];
  let used = 0;
  for (const doc of sources) {
    const size = utf8Len(doc.text);
    if (kept.length > 0 && used + size > budgetBytes) break;
    kept.push({ ...doc, id: kept.length + 1 });
    used += size;
  }
  return kept;
}

export async function runWebSearch(
  query: string,
  targetUrl: string,
  locale: string,
  onProgress?: (progress: SearchProgress) => void,
  mode: SearchMode = 'standard',
  maxSourcesOverride?: number,
  history = '',
  urls: readonly string[] = [],
  plannedQuestion = false,
  asker?: SearchAsker,
  recent?: TemporalFilter,
): Promise<SearchOutcome> {
  if (urls.length > 0) return runOverGivenUrls(query, targetUrl, locale, onProgress, maxSourcesOverride, history, urls, asker);
  if (mode === 'deep') return runDeepResearch(query, targetUrl, locale, onProgress, history, asker, recent);
  const isByok = isByokTargetUrl(targetUrl);
  const channel = plannerChannel(targetUrl, mode, history, query, plannedQuestion);
  onProgress?.({
    stage: 'outline',
    phases: [
      ...(channel === 'none' ? [] : ['plan' as const]),
      'search', 'read',
      ...(isByok && mode === 'standard' ? ['summarize' as const] : []),
      'write',
    ],
  });
  if (channel !== 'none') onProgress?.({ stage: 'planning', queries: [] });
  const planned = await buildPlan(channel, query, targetUrl, locale, history, mode);
  const plan = recent ? { ...planned, temporal: recent } : planned;
  sendLog(`🔎 [Search] mode=${mode} temporal=${plan.temporal} queries=${plan.queries.length} — "${preview(query)}"`);
  if (channel !== 'none') sendLog(`🔎 [Search] planned queries: ${JSON.stringify(plan.queries)}`);

  const question = plan.resolved?.trim() || query;
  if (question !== query) sendLog(`🔎 [Search] follow-up resolved to "${preview(question)}"`);

  onProgress?.({ stage: 'planning', queries: plan.queries });

  const { hits, partiallyBlocked } = await collectHits(plan, locale, onProgress);
  if (hits.length === 0) {
    throw new SearchPipelineError('search.error.noResults', 'No search results found');
  }
  sendLog(`🔎 [Search] ${hits.length} results${partiallyBlocked ? ' (some queries were refused by every engine)' : ''} — fetching top pages...`);
  onProgress?.({ stage: 'searched', hits: hits.length });

  const orderedHits = rankByQuality(hits, [question, ...plan.queries].join('\n'));
  const writer = answerWriter(history, asker);
  const defaultMaxSources = mode === 'quick' ? QUICK_MAX_SOURCES : isByok ? BYOK_MAX_SOURCES : WEB_STANDARD_MAX_SOURCES;
  const maxSources = maxSourcesOverride ?? defaultMaxSources;
  const settle = maxSourcesOverride === undefined && (mode === 'quick' || !isByok) ? SETTLE : undefined;
  const targets = selectTargets(orderedHits, maxSources + HARVEST_SPARE_TARGETS, true);
  throwIfStopped();
  onProgress?.({ stage: 'fetching', count: Math.min(targets.length, maxSources) });
  const mapper = isByok && mode === 'standard' && mapsInParallel(targetUrl)
    ? createDocumentMapper(question, targetUrl, locale, plan.queries.join('\n'))
    : null;
  if (mapper) sendLog(`🔎 [Search] Summarizing as pages arrive (${mapConcurrency(targetUrl)} at a time)...`);
  const docs = await harvest(
    targets,
    maxSources,
    (url) => onProgress?.({ stage: 'read', host: citationHost(url), url }),
    mapper ? (doc) => mapper.enqueue(doc) : undefined,
    (url) => onProgress?.({ stage: 'readFailed', host: citationHost(url), url }),
    settle ? { settle } : {},
  );
  if (docs.length === 0) {
    throw new SearchPipelineError('search.error.noSources', 'No source pages could be read');
  }

  onProgress?.({ stage: 'analyzing' });
  const scored = rankSourcesScored(docs, question);
  const summaries = mode === 'quick' ? resultSummaries(orderedHits, docs, QUICK_SUMMARY_SOURCES) : [];
  if (summaries.length > 0) sendLog(`🔎 [Search] Quick mode adds ${summaries.length} result summaries beside ${docs.length} page(s)`);
  const packed: PackedSources = mode === 'quick'
    ? {
        sources: buildQuickSources(scored, summaries, plan, targetUrl, writer.reserve),
        repack: () => buildQuickSources(scored, summaries, plan, targetUrl, writer.reserve),
      }
    : await buildSources(scored, question, plan, targetUrl, locale, mapper, writer.reserve, onProgress);
  if (packed.sources.length === 0) {
    throw new SearchPipelineError('search.error.noRelevant', 'No sources were relevant to the query');
  }

  onProgress?.({ stage: 'synthesizing' });
  sendLog('🔎 [Search] Synthesizing cited answer...');
  const { raw, sources } = await synthesizePacked(packed, targetUrl, (docs) => buildCitedPrompt({
    query: question,
    docs,
    locale,
    concise: mode === 'quick' && asker?.part !== true,
    lean: isLeanPromptProvider(targetUrl),
    history: writer.history,
    ...askerPromptFields(asker),
  }));
  return { answer: linkifyCitations(raw, sources), sources, ...(partiallyBlocked ? { partiallyBlocked } : {}) };
}

function askerPromptFields(asker: SearchAsker | undefined): Pick<CitedPromptOptions, 'asker' | 'uiLanguage' | 'part'> {
  if (!asker) return {};
  return { asker: asker.words, uiLanguage: asker.uiLanguage === true, ...(asker.part ? { part: true } : {}) };
}

function answerWriter(history: string, asker: SearchAsker | undefined): { history: string; reserve: string } {
  const writerHistory = history || asker?.history || '';
  return { history: writerHistory, reserve: [writerHistory, asker?.words ?? ''].filter(Boolean).join('\n') };
}

async function runOverGivenUrls(
  query: string,
  targetUrl: string,
  locale: string,
  onProgress: ((progress: SearchProgress) => void) | undefined,
  maxSourcesOverride: number | undefined,
  history: string,
  urls: readonly string[],
  asker?: SearchAsker,
): Promise<SearchOutcome> {
  const writer = answerWriter(history, asker);
  const plan = planQuery(query);
  const unique = [...new Set(urls.map((url) => url.trim()).filter(Boolean))].filter(isFetchableWebUrl);
  if (unique.length === 0) {
    throw new SearchPipelineError('search.error.noSources', 'No readable page URLs were given');
  }
  const maxSources = maxSourcesOverride ?? unique.length;
  sendLog(`🔎 [Search] reading ${unique.length} given page(s) — "${preview(query)}"`);
  onProgress?.({ stage: 'outline', phases: ['read', 'write'] });
  throwIfStopped();
  onProgress?.({ stage: 'fetching', count: Math.min(unique.length, maxSources) });

  const docs = await harvest(
    unique.map((url) => ({ title: url, url })),
    maxSources,
    (url) => onProgress?.({ stage: 'read', host: citationHost(url), url }),
    undefined,
    (url) => onProgress?.({ stage: 'readFailed', host: citationHost(url), url }),
    { recall: false },
  );
  if (docs.length === 0) {
    throw new SearchPipelineError('search.error.noSources', 'No source pages could be read');
  }

  onProgress?.({ stage: 'analyzing' });
  const packed = await buildSources(
    rankSourcesScored(docs, query), query, plan, targetUrl, locale, null, writer.reserve, onProgress, true,
  );
  if (packed.sources.length === 0) {
    throw new SearchPipelineError('search.error.noRelevant', 'No sources were relevant to the query');
  }

  onProgress?.({ stage: 'synthesizing' });
  sendLog('🔎 [Search] Synthesizing cited answer...');
  const { raw, sources } = await synthesizePacked(packed, targetUrl, (docs) => buildCitedPrompt({
    query,
    docs,
    locale,
    concise: false,
    lean: isLeanPromptProvider(targetUrl),
    history: writer.history,
    ...askerPromptFields(asker),
  }));
  return { answer: linkifyCitations(raw, sources), sources };
}
