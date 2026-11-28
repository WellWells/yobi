import { isByokTargetUrl } from '../../shared/types';
import type { SearchMode } from '../../shared/types';
import { sendLog } from '../helpers';
import { planQuery } from './router';
import { planQueryLlm, planQueryWeb } from './planner';
import { searchWeb, SerpChallengeError } from './serp';
import { fuseRankings, hitKey } from './fuse';
import { enginesBlockedError, SearchPipelineError } from './pipelineError';
import { runDeepResearch } from './deep';
import { harvest, selectTargets, HARVEST_SPARE_TARGETS } from './harvest';
import { rankHits, rankSourcesScored } from './rank';
import { postKey, rankByQuality } from './hitQuality';
import { distinctQueries } from './queryNormalize';
import type { ScoredSource } from './rank';
import { extractRelevant } from './extract';
import { createDocumentMapper, mapConcurrency, mapDocuments } from './mapReduce';
import type { DocumentMapper } from './mapReduce';
import {
  isLeanPromptProvider, quickSynthesisBudget, reserveForHistory, standardWebBudget, synthesisBudget, UNBOUNDED,
} from './budgets';
import type { SynthesisBudget } from './budgets';
import { charsPlusBreaks, utf8Len } from '../../shared/textBudget';
import { isFetchableWebUrl } from '../../shared/webUrl';
import { citationHost } from '../../shared/citations';
import { buildCitedPrompt, linkifyCitations, synthesize } from './synthesize';
import { resendIfGeminiCapFell } from '../providers/geminiPromptTooLong';
import type { QueryPlan, SearchAsker, SearchOutcome, SerpHit, SourceDoc, TemporalFilter } from './types';
import type { ResearchPhaseId } from '../../shared/researchProgress';

export type { SearchAsker, SearchOutcome, SerpHit, SourceDoc } from './types';
export { buildSearchHistory } from './history';

export type SearchProgress =
  /** The phases this search will go through, sent first so the whole checklist shows at once. */
  | { stage: 'outline'; phases: ResearchPhaseId[] }
  | { stage: 'planning'; queries: string[] }
  /** One query's results as it returns (refused: every engine refused or failed it). */
  | { stage: 'results'; query: string; hits: SerpHit[]; refused: boolean }
  | { stage: 'searched'; hits: number }
  | { stage: 'fetching'; count: number }
  | { stage: 'read'; host: string; url: string }
  | { stage: 'readFailed'; host: string; url: string }
  | { stage: 'analyzing' }
  | { stage: 'summarizing'; total: number }
  | { stage: 'summarized'; kept: boolean }
  | { stage: 'synthesizing' }
  /** deep: the sub-questions' findings are being written, `total` of them. */
  | { stage: 'finding'; total: number }
  | { stage: 'found' }
  /** deep: the findings are checked for gaps. */
  | { stage: 'reviewing' }
  /** deep: the gaps found, now being researched one by one (none = the findings were enough). */
  | { stage: 'followups'; questions: string[] }
  | { stage: 'followedUp' }
  /** deep: more pages joined the read phase after it had finished. */
  | { stage: 'fetchingMore'; count: number };

export { SearchPipelineError } from './pipelineError';

const BYOK_MAX_SOURCES = 12;
const BYOK_MAP_MAX_SINGLE_KEY = 8;

/**
 * The target summarizes more than one page at a time: a key group, or one key whose own count is
 * above one. Only then are all relevant pages summarized, and as they arrive; one at a time keeps
 * the single-key cap.
 */
function mapsInParallel(targetUrl: string): boolean {
  return mapConcurrency(targetUrl) > 1;
}
/*
 * Quick mode answers from many results, not from a few pages read whole (the way Perplexity is
 * fast): five pages read in parallel, plus the summaries the engines already returned for the
 * results it did not read — they cost no request and carry most of the breadth.
 */
export const QUICK_MAX_SOURCES = 5;
/** Standard on a web provider: twice the pages of before, packed to `standardWebBudget`. */
export const WEB_STANDARD_MAX_SOURCES = 6;
/** Once 3 pages are read the rest get this long, then are cancelled: more pages, not a slower answer. */
export const SETTLE = { after: 3, graceMs: 2_500 } as const;
/**
 * A web provider summarizes page by page only when its best 3 pages overflow (what the decision was
 * made on when it read 3), and summarizes only those: reading more pages adds no model request.
 */
export const MAP_DECISION_PAGES = 3;
export const QUICK_SUMMARY_SOURCES = 8;
/** Shorter than this, a result's summary is a title echo or a cookie notice, not evidence. */
const MIN_SUMMARY_CHARS = 40;

function preview(text: string): string {
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}

type PlannerChannel = 'byok' | 'web' | 'none';

/*
 * On BYOK the planner is a cheap side call (~1 s, never past `PLANNER_DEADLINE_MS`): every search
 * gets one, quick mode included — working out what the user is after comes before searching for it.
 * On a browser provider it is a full extra round trip on the answer's lane, so it runs only for
 * follow-ups and long standard requests; the answer's own prompt works out the purpose there.
 */
function plannerChannel(targetUrl: string, mode: SearchMode, history: string, query: string, plannedQuestion: boolean): PlannerChannel {
  // The agent wrote this question from the user's goal: planning it again only adds a wait.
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

/** The plan's queries, each across the engines; a page several queries find rises (`fuseRankings`). */
async function runQueries(
  queries: string[],
  temporal: TemporalFilter,
  locale: string,
  onProgress?: (progress: SearchProgress) => void,
): Promise<{ hits: SerpHit[]; challenged: boolean }> {
  let challenged = false;
  const distinct = distinctQueries(queries);
  if (distinct.length < queries.length) sendLog(`🔎 [Search] ${queries.length - distinct.length} near-duplicate query(ies) not sent`);
  const perQuery = await Promise.all(
    distinct.map((q, slot) => searchWeb(q, temporal, locale, slot).then((hits) => {
      onProgress?.({ stage: 'results', query: q, hits, refused: false });
      return hits;
    }, (err: unknown) => {
      if (err instanceof SerpChallengeError) {
        challenged = true;
        sendLog(`🔎 [Search] ${err.message}`);
      } else {
        sendLog(`🔎 [Search] query failed (${err instanceof Error ? err.message : String(err)})`);
      }
      onProgress?.({ stage: 'results', query: q, hits: [], refused: true });
      return [] as SerpHit[];
    })),
  );
  return { hits: fuseRankings(perQuery), challenged };
}

interface CollectedHits {
  hits: SerpHit[];
  /** Some queries got the verification page while others answered: fewer sources than the plan would have found. */
  partiallyBlocked: boolean;
}

async function collectHits(plan: QueryPlan, locale: string, onProgress?: (progress: SearchProgress) => void): Promise<CollectedHits> {
  const first = await runQueries(plan.queries, plan.temporal, locale, onProgress);
  if (first.hits.length > 0) return { hits: first.hits, partiallyBlocked: first.challenged };
  if (first.challenged) throw enginesBlockedError();
  if (plan.temporal === 'none') return { hits: [], partiallyBlocked: false };

  sendLog(`🔎 [Search] the "${plan.temporal}" recency filter left no results — retrying without it`);
  const retry = await runQueries(plan.queries, 'none', locale, onProgress);
  if (retry.hits.length === 0 && retry.challenged) throw enginesBlockedError();
  return { hits: retry.hits, partiallyBlocked: retry.challenged };
}

export async function searchSourceList(query: string, locale: string, limit: number): Promise<SerpHit[]> {
  const plan = planQuery(query);
  sendLog(`🔎 [Search] list mode temporal=${plan.temporal} — "${preview(query)}"`);
  const { hits } = await collectHits(plan, locale);
  return selectTargets(rankHits(hits, [query, ...plan.queries].join('\n')), limit);
}

/**
 * The sources a synthesis prompt carries, and how to pack them again at the budget that holds when
 * `repack` is called: Gemini's cap can fall while the prompt is on its way.
 */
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
  /** Pages the user named: every one is weighed for summarizing, against the whole window. */
  given = false,
): Promise<PackedSources> {
  // Searched pages on a web provider pack to its standard cap; the user's own pages get the window.
  const budgetNow = (): SynthesisBudget => (given || isByokTargetUrl(targetUrl)
    ? reserveForHistory(synthesisBudget(targetUrl), history)
    : standardWebBudget(targetUrl, history));
  const budget = budgetNow();
  if (!isByokTargetUrl(targetUrl)) {
    const relevant = scored.map((entry) => entry.doc);
    const weighed = given ? relevant : relevant.slice(0, MAP_DECISION_PAGES);
    const rest = relevant.slice(weighed.length);
    // A web provider has no cheap side channel, so mapping costs one serial round trip per
    // page. When the sources already fit, extracting keeps the wording the summaries would lose.
    // Weighed against the provider's whole window, as before the 30,000 cap: the cap packs
    // tighter, it must not buy a model request.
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
      // A page the user named is summarized whole: they asked for that page, not the parts of it
      // that repeat their words.
      : await mapDocuments(mapInputs, query, targetUrl, locale, onEach, given ? undefined : plan.queries.join('\n')),
    budget.bytes,
  );
  // A BYOK budget does not move.
  return { sources, repack: () => sources };
}

/** One synthesis; when the Gemini page refused it unsent because its cap fell, packed again and sent once more. */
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

/** Opens the summarize phase with its count, and returns what reports each page as it finishes. */
function summaryReporter(
  onProgress: ((progress: SearchProgress) => void) | undefined,
  total: number,
): ((kept: boolean) => void) | undefined {
  if (!onProgress) return undefined;
  onProgress({ stage: 'summarizing', total });
  return (kept) => onProgress({ stage: 'summarized', kept });
}

/**
 * How far over the prompt budget the sources must run before summarizing them page by page (a
 * serial ~10 s round trip each on a web provider) is worth it. A search wants a quick answer, so it
 * waits until two thirds of the text would be dropped; pages the user named must all be read, so
 * anything that does not fit gets summarized.
 */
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
  onEach: ((kept: boolean) => void) | undefined,
): Promise<SourceDoc[]> {
  sendLog(`🔎 [Search] Sources overflow the prompt — summarizing ${docs.length} page(s) one at a time first...`);
  const mapped = await mapDocuments(docs, query, targetUrl, locale, onEach);
  // Every page can come back irrelevant; handing synthesis nothing would turn a slow answer
  // into no answer, so fall back to the extractive path over the originals.
  if (mapped.length === 0) {
    sendLog('🔎 [Search] map returned nothing — falling back to extraction over the raw sources');
    return docs;
  }
  return mapped;
}

/**
 * The results quick mode did not read, as short sources of their own: the engine's summary of the
 * page and its date. Video pages count — a summary is all a reader would get from one anyway.
 */
export function resultSummaries(hits: readonly SerpHit[], read: readonly SourceDoc[], limit: number): SourceDoc[] {
  // A Reddit post is one page on every mirror: its summary says what the read copy already did.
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

/** `read 63418 chars → 19873/20000 chars+breaks`: what the pages held against what was packed. */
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
): Promise<SearchOutcome> {
  if (urls.length > 0) return runOverGivenUrls(query, targetUrl, locale, onProgress, maxSourcesOverride, history, urls, asker);
  if (mode === 'deep') return runDeepResearch(query, targetUrl, locale, onProgress, history, asker);
  const isByok = isByokTargetUrl(targetUrl);
  // A browser provider's quick mode skips the planner to stay quick — but a follow-up without it is
  // searched verbatim, and no amount of speed saves an answer to the wrong question.
  const channel = plannerChannel(targetUrl, mode, history, query, plannedQuestion);
  // Summarizing page by page is certain only on BYOK standard; a web provider decides once it sees
  // whether the pages overflow, and the phase joins the list then.
  onProgress?.({
    stage: 'outline',
    phases: [
      ...(channel === 'none' ? [] : ['plan' as const]),
      'search', 'read',
      ...(isByok && mode === 'standard' ? ['summarize' as const] : []),
      'write',
    ],
  });
  // Tens of seconds can pass here; without this the UI sits on the previous stage and reads as a hang.
  if (channel !== 'none') onProgress?.({ stage: 'planning', queries: [] });
  const plan = await buildPlan(channel, query, targetUrl, locale, history, mode);
  sendLog(`🔎 [Search] mode=${mode} temporal=${plan.temporal} queries=${plan.queries.length} — "${preview(query)}"`);
  if (channel !== 'none') sendLog(`🔎 [Search] planned queries: ${JSON.stringify(plan.queries)}`);

  // Everything downstream — ranking, extraction, the answer itself — reads the question, so a
  // follow-up must arrive here already carrying its subject.
  const question = plan.resolved?.trim() || query;
  if (question !== query) sendLog(`🔎 [Search] follow-up resolved to "${preview(question)}"`);

  onProgress?.({ stage: 'planning', queries: plan.queries });

  const { hits, partiallyBlocked } = await collectHits(plan, locale, onProgress);
  if (hits.length === 0) {
    throw new SearchPipelineError('search.error.noResults', 'No search results found');
  }
  sendLog(`🔎 [Search] ${hits.length} results${partiallyBlocked ? ' (some queries were refused by every engine)' : ''} — fetching top pages...`);
  onProgress?.({ stage: 'searched', hits: hits.length });

  // The planned queries count as the question's words too: an English variant's hits share no
  // word with a Chinese question.
  const orderedHits = rankByQuality(hits, [question, ...plan.queries].join('\n'));
  const writer = answerWriter(history, asker);
  const defaultMaxSources = mode === 'quick' ? QUICK_MAX_SOURCES : isByok ? BYOK_MAX_SOURCES : WEB_STANDARD_MAX_SOURCES;
  const maxSources = maxSourcesOverride ?? defaultMaxSources;
  // BYOK standard reads its 12 in parallel to summarize them; a count a flow asked for is read in full.
  const settle = maxSourcesOverride === undefined && (mode === 'quick' || !isByok) ? SETTLE : undefined;
  const targets = selectTargets(orderedHits, maxSources + HARVEST_SPARE_TARGETS, true);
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
    concise: mode === 'quick',
    lean: isLeanPromptProvider(targetUrl),
    history: writer.history,
    ...(asker ? { asker: asker.words, uiLanguage: asker.uiLanguage === true } : {}),
  }));
  return { answer: linkifyCitations(raw, sources), sources, ...(partiallyBlocked ? { partiallyBlocked } : {}) };
}

/**
 * What the answer's prompt carries besides the sources: the conversation, and the asker's words
 * when the query is someone else's keywords. Both come out of the sources' allowance (`reserve`).
 * Only the writer reads the asker's conversation — the planner and the ranking keep the query.
 */
function answerWriter(history: string, asker: SearchAsker | undefined): { history: string; reserve: string } {
  const writerHistory = history || asker?.history || '';
  return { history: writerHistory, reserve: [writerHistory, asker?.words ?? ''].filter(Boolean).join('\n') };
}

/**
 * The caller already knows which pages to read, so there is nothing to plan and nothing to
 * search: harvest exactly these, then reuse the same map/extract/synthesize tail. Used by
 * `research`'s `urls` field — "summarize these five articles for me".
 */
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
  // Regex-only plan: its queries are the extraction keywords, and a planner round trip buys
  // nothing when the pages are already chosen.
  const plan = planQuery(query);
  // Defence in depth: the skill already filtered, but this function is the last stop before a
  // URL reaches a page loader, and a `file://` here would read a local file as a "source".
  const unique = [...new Set(urls.map((url) => url.trim()).filter(Boolean))].filter(isFetchableWebUrl);
  if (unique.length === 0) {
    throw new SearchPipelineError('search.error.noSources', 'No readable page URLs were given');
  }
  const maxSources = maxSourcesOverride ?? unique.length;
  sendLog(`🔎 [Search] reading ${unique.length} given page(s) — "${preview(query)}"`);
  onProgress?.({ stage: 'outline', phases: ['read', 'write'] });
  onProgress?.({ stage: 'fetching', count: Math.min(unique.length, maxSources) });

  // No `selectTargets`: it caps hits per host, and five pages the user named from one site are
  // five pages they want read.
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
    ...(asker ? { asker: asker.words, uiLanguage: asker.uiLanguage === true } : {}),
  }));
  return { answer: linkifyCitations(raw, sources), sources };
}
