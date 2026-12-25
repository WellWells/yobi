import { sendLog } from '../../helpers';
import { makeCheckpointStore } from '../checkpoint';
import { openSeenCache, type SeenCheckpoint } from '../seenCache';
import { keptItems } from './listNews';
import { FlowUserError } from '../userError';
import { RSS_BURST_CAP } from './rssRead';
import { PttBoardMissingError, PttHttpError, pttService, type PttService } from '../../ptt/pttService';
import { pttListUrl, type PttListing, type PttQuery } from '../../ptt/pttListing';
import { pttKeywordHasOperator, pttMinScore } from '../../../shared/pttBoard';
import { localIsoString } from '../../../shared/localTime';

const pttBoardCheckpoints = makeCheckpointStore<SeenCheckpoint>('ptt_board');

const FIRST_RUN_COUNT = 1;
const MAX_PAGES = 3;
const MAX_PAGES_OWED = 10;

interface OwedPage {
  until: number;
}

export function pttBoardQuery(config: Record<string, string>): PttQuery {
  const board = (config.board ?? '').trim();
  if (!board) throw new FlowUserError('flow.error.pttBoardEmpty', {}, 'PTT board: no board given');
  const keyword = (config.keyword ?? '').trim();
  if (pttKeywordHasOperator(keyword)) {
    throw new FlowUserError('flow.error.pttKeywordOperator', { keyword }, `PTT board: the keyword "${keyword}" holds a PTT search operator`);
  }
  const minScore = pttMinScore(config.scoreMode, config.score);
  if (minScore === null) {
    throw new FlowUserError('flow.error.pttScore', {}, `PTT board: the score must be a whole number from 1 to 100, not "${config.score ?? ''}"`);
  }
  return { board, ...(keyword ? { keyword } : {}), ...(minScore !== 0 ? { minScore } : {}) };
}

function boardMissing(board: string): FlowUserError {
  return new FlowUserError('flow.error.pttBoardMissing', { board }, `PTT board not found: ${board}`);
}

export async function readPttBoard(
  config: Record<string, string>,
  signal: AbortSignal | undefined,
  service: PttService,
): Promise<{ query: PttQuery; url: string; posts: PttListing[]; hasOlder: boolean | null }> {
  const typed = pttBoardQuery(config);
  try {
    const board = await service.resolveBoard(typed.board, signal);
    if (!board) throw boardMissing(typed.board);
    const query = { ...typed, board };
    const { url, posts, hasOlder } = await service.listPosts(query, signal);
    return { query, url, posts: newestFirst(posts), hasOlder };
  } catch (err) {
    if (err instanceof PttBoardMissingError) throw boardMissing(err.board);
    if (err instanceof PttHttpError) {
      throw new FlowUserError('flow.error.pttUnavailable', { status: String(err.status) }, `PTT is not answering (HTTP ${err.status})`);
    }
    throw err;
  }
}

function newestFirst(posts: readonly PttListing[]): PttListing[] {
  return [...posts].sort((a, b) => b.postedAt - a.postedAt);
}

async function withOlderPages(
  first: { query: PttQuery; posts: PttListing[]; hasOlder: boolean | null },
  isNew: (post: PttListing) => boolean,
  owed: OwedPage | null,
  signal: AbortSignal | undefined,
  service: PttService,
): Promise<{ posts: PttListing[]; owed: OwedPage | null }> {
  const byLink = new Map(first.posts.map((post) => [post.link, post]));
  const goesOn = (post: PttListing): boolean => isNew(post) || (owed !== null && post.postedAt >= owed.until);
  const maxPages = owed ? MAX_PAGES_OWED : MAX_PAGES;
  let last = first.posts;
  let more = first.hasOlder !== false;
  let failed = false;
  for (let page = 2; page <= maxPages && more && last.length > 0 && last.every(goesOn); page += 1) {
    try {
      const { posts, hasOlder } = await service.listPosts({ ...first.query, page }, signal);
      last = posts;
      more = hasOlder !== false;
    } catch (err) {
      signal?.throwIfAborted();
      sendLog(`📰 [Flow] PTT board: page ${page} could not be read (${err instanceof Error ? err.message : String(err)}) — read next run`);
      failed = true;
      break;
    }
    for (const post of last) if (!byLink.has(post.link)) byLink.set(post.link, post);
  }
  if (owed && !failed && more && last.length > 0 && last.every(goesOn)) {
    sendLog(`📰 [Flow] PTT board: the page an earlier run could not read is more than ${maxPages} pages back by now — its articles are not told`);
  }
  const oldest = Math.min(...[...byLink.values()].map((post) => post.postedAt));
  return {
    posts: newestFirst([...byLink.values()]),
    owed: failed ? { until: Math.min(oldest, owed?.until ?? oldest) } : null,
  };
}

export function pttBoardItem(post: PttListing): Record<string, string> {
  return {
    title: post.title,
    link: post.link,
    board: post.board,
    author: post.author,
    score: String(post.score),
    date: localIsoString(new Date(post.postedAt)),
  };
}

export async function execPttBoard(
  config: Record<string, string>,
  stepId: string,
  signal?: AbortSignal,
  service: PttService = pttService(),
): Promise<string> {
  const firstPage = await readPttBoard(config, signal, service);
  const { query, url } = firstPage;
  sendLog(`📰 [Flow] PTT board step — ${url}: ${firstPage.posts.length} article(s) on the first page`);

  const queryKey = `ptt-query:${pttListUrl({ ...query, board: query.board.toLowerCase() })}`;
  const cache = await openSeenCache(pttBoardCheckpoints, stepId);
  const inWindow = (post: PttListing): boolean => post.postedAt >= cache.newSince;
  const newQuery = !cache.isKnown(queryKey) && !cache.lapsed;
  const owedSource = `ptt-owed:${queryKey}`;
  const owedBefore = cache.waiting<OwedPage>(owedSource);
  const { posts: read, owed } = newQuery
    ? { posts: firstPage.posts, owed: null }
    : await withOlderPages(
      firstPage, (post) => !cache.isKnown(post.link) && inWindow(post),
      owedBefore.size > 0 ? { until: Math.min(...[...owedBefore.values()].map(({ until }) => until)) } : null, signal, service,
    );
  const owedKey = owed ? `${owedSource}:${owed.until}` : '';
  const listed = new Set(read.map((post) => post.link));
  const posts = newestFirst([...read, ...[...cache.waiting<PttListing>(queryKey).values()].filter((post) => !listed.has(post.link))]);
  const observed = [queryKey, ...posts.map((p) => p.link), ...[...owedBefore.keys()].filter((key) => key !== owedKey)];
  const freshLinks = new Set(cache.freshOf(observed));
  let deferred: PttListing[] = [];

  let out: PttListing[];
  if (newQuery) {
    out = posts.slice(0, FIRST_RUN_COUNT).filter(inWindow);
    sendLog(`📰 [Flow] PTT board: new query — seeding the checkpoint, returning ${out.length} article(s)`);
  } else {
    const unseen = posts.filter((p) => freshLinks.has(p.link));
    const recent = unseen.filter((post) => inWindow(post) || cache.isWaiting(post.link));
    if (recent.length < unseen.length) {
      sendLog(`📰 [Flow] PTT board: ${unseen.length - recent.length} unseen article(s) posted before the seen window — dropped`);
    }
    out = recent.slice(0, RSS_BURST_CAP);
    deferred = recent.slice(RSS_BURST_CAP);
    if (recent.length > RSS_BURST_CAP) sendLog(`📰 [Flow] PTT board: burst of ${recent.length} — returning the newest ${RSS_BURST_CAP}, the rest next run`);
    sendLog(`📰 [Flow] PTT board: ${out.length} new article(s) since the last run`);
  }
  const keep = keptItems<PttListing>([...out, ...deferred], () => queryKey, (p) => p.link);
  if (owed) keep.set(owedKey, { source: owedSource, item: owed });
  await cache.commit({
    observed, handed: out.map((p) => p.link), deferred: [...(owed ? [owedKey] : []), ...deferred.map((p) => p.link)], keep,
  });
  return out.length === 0 ? '[]' : JSON.stringify(out.map(pttBoardItem));
}
