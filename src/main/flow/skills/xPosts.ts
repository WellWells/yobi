import { arr, obj, str, type Json } from './jsonPick';
import type { XGraphqlResult } from './xSsr';
import type { XPost, XThread } from './postTypes';
import { num, articleBody, readTweet } from './xTweet';

export type { XPost, PostPick, PostPicks, XVideoVariant, PostStream, XMedia, XThread, PushLine, UnreadPushes, PushThread } from './postTypes';
export { snowflakeTime, postLink, readTweet } from './xTweet';

export interface TimelinePost {
  post: XPost;
  pinned: boolean;
}

export { formatPostTime } from '../../../shared/postCard';

function findInstructions(node: unknown, depth = 0): unknown[] | null {
  if (depth > 12) return null;
  const o = obj(node);
  if (!o) return null;
  if (Array.isArray(o.instructions)) return o.instructions;
  for (const value of Object.values(o)) {
    const found = findInstructions(value, depth + 1);
    if (found) return found;
  }
  return null;
}

interface Entry {
  post: XPost;
  pinned: boolean;
  inModule: boolean;
}

function kindOf(node: Json | undefined): unknown {
  return node?.__typename ?? node?.type ?? node?.entryType;
}

function tweetIn(holder: Json | undefined, article?: Json): XPost | null {
  const content = obj(holder?.content) ?? obj(holder?.itemContent);
  return readTweet(obj(content?.tweet_results)?.result, article);
}

function entryPosts(entry: unknown, pinned: boolean, article?: Json): Entry[] {
  const content = obj(obj(entry)?.content);
  if (!content) return [];
  if (kindOf(content) === 'TimelineTimelineModule' || content.entryType === 'TimelineTimelineModule') {
    return arr(content.items).flatMap((raw) => {
      const post = tweetIn(obj(obj(raw)?.item), article);
      return post ? [{ post, pinned, inModule: true }] : [];
    });
  }
  const post = tweetIn(content, article);
  return post ? [{ post, pinned, inModule: false }] : [];
}

function timelineEntries(data: unknown, article?: Json): Entry[] {
  const out: Entry[] = [];
  for (const raw of findInstructions(data) ?? []) {
    const instruction = obj(raw);
    const kind = kindOf(instruction);
    if (kind === 'TimelinePinEntry') out.push(...entryPosts(instruction?.entry, true, article));
    if (kind === 'TimelineAddEntries') {
      for (const entry of arr(instruction?.entries)) out.push(...entryPosts(entry, false, article));
    }
  }
  return out;
}

function sameHandle(a: unknown, b: string): boolean {
  return typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
}

export function readProfilePosts(results: XGraphqlResult[], handle: string): TimelinePost[] | null {
  for (const result of results) {
    if ('focalTweetId' in result.variables) continue;
    const named = typeof result.variables.screenName === 'string';
    if (named && !sameHandle(result.variables.screenName, handle)) continue;
    if (!findInstructions(result.data)) continue;
    const entries = timelineEntries(result.data);
    if (!named && !entries.some((entry) => sameHandle(entry.post.author, handle))) continue;
    return entries.map(({ post, pinned }) => ({ post, pinned }));
  }
  return null;
}

export interface XTrend {
  name: string;
  context: string;
  volume: string;
  link: string;
}

function searchLink(query: string): string {
  return `https://x.com/search?q=${encodeURIComponent(query)}&src=trend_click&vertical=trends`;
}

interface RankedTrend extends XTrend {
  rank: number;
}

function readTrend(node: Json): RankedTrend | null {
  const name = str(node.name).trim();
  if (!name) return null;
  const meta = obj(node.trend_metadata) ?? obj(node.trendMetadata);
  const context = str(meta?.domain_context) || str(meta?.domainContext) || str(node.domain_context);
  const volume = str(meta?.meta_description) || str(meta?.metaDescription) || str(node.meta_description);
  const rank = num(node.rank);
  return { name, context: context.trim(), volume: volume.trim(), link: searchLink(name), rank };
}

function collectTrends(node: unknown, out: RankedTrend[], depth = 0): void {
  if (depth > 40) return;
  if (Array.isArray(node)) {
    for (const item of node) collectTrends(item, out, depth + 1);
    return;
  }
  const o = obj(node);
  if (!o) return;
  if (kindOf(o) === 'TimelineTrend' || o.itemType === 'TimelineTrend') {
    const trend = readTrend(o);
    if (trend) out.push(trend);
    return;
  }
  for (const value of Object.values(o)) collectTrends(value, out, depth + 1);
}

function isTrendingTimeline(result: XGraphqlResult): boolean {
  return typeof result.variables.timelineId === 'string';
}

export function hasTrendingTimeline(results: XGraphqlResult[]): boolean {
  return results.some((result) => isTrendingTimeline(result) && (readTrends([result])?.length ?? 0) > 0);
}

export function readTrends(results: XGraphqlResult[]): XTrend[] | null {
  const timeline = results.filter(isTrendingTimeline);
  const source = timeline.length > 0 ? timeline : results;
  const found: RankedTrend[] = [];
  for (const result of source) collectTrends(result.data, found);
  if (found.length === 0) return null;
  const ranked = found.every((trend) => trend.rank > 0)
    ? [...found].sort((a, b) => a.rank - b.rank)
    : found;
  const seen = new Set<string>();
  return ranked
    .filter((trend) => {
      const key = trend.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(({ name, context, volume, link }) => ({ name, context, volume, link }));
}

export function readSearchPosts(results: XGraphqlResult[]): XPost[] | null {
  let found = false;
  const seen = new Set<string>();
  const posts: XPost[] = [];
  for (const result of results) {
    if (typeof result.variables.rawQuery !== 'string' || !findInstructions(result.data)) continue;
    found = true;
    for (const { post } of timelineEntries(result.data)) {
      if (seen.has(post.id)) continue;
      seen.add(post.id);
      posts.push(post);
    }
  }
  return found ? posts : null;
}

export function readThread(results: XGraphqlResult[], focalId: string): XThread | null {
  let focal: XPost | undefined;
  const seen = new Set<string>([focalId]);
  const replies: XPost[] = [];
  const article = fullArticle(results, focalId);
  for (const result of results) {
    if (result.variables.focalTweetId !== focalId) continue;
    const entries = timelineEntries(result.data, article);
    focal ??= entries.find((e) => e.post.id === focalId)?.post;
    for (const { post, inModule } of entries) {
      if (!inModule || seen.has(post.id)) continue;
      seen.add(post.id);
      replies.push(post);
    }
  }
  return focal ? { focal, replies } : null;
}

function isAboutPost(result: XGraphqlResult, focalId: string): boolean {
  return result.variables.focalTweetId === focalId || result.variables.restId === focalId;
}

function findFullArticle(node: unknown, depth = 0): Json | undefined {
  if (depth > 16) return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findFullArticle(item, depth + 1);
      if (found) return found;
    }
    return undefined;
  }
  const o = obj(node);
  if (!o) return undefined;
  const article = obj(obj(o.article_results)?.result);
  if (article && articleBody(article)) return article;
  for (const value of Object.values(o)) {
    const found = findFullArticle(value, depth + 1);
    if (found) return found;
  }
  return undefined;
}

function fullArticle(results: XGraphqlResult[], focalId: string): Json | undefined {
  for (const result of results) {
    if (result.variables.restId !== focalId) continue;
    const found = findFullArticle(result.data);
    if (found) return found;
  }
  return undefined;
}

const HIDDEN_POST_KINDS = new Set(['TweetTombstone', 'TweetUnavailable', 'TimelineTombstone']);

function hiddenUnder(node: unknown, ours: boolean, focalId: string, depth: number): boolean {
  if (depth > 24) return false;
  if (Array.isArray(node)) return node.some((item) => hiddenUnder(item, ours, focalId, depth + 1));
  const o = obj(node);
  if (!o) return false;
  const entryId = o.entryId ?? o.entry_id;
  if (typeof entryId === 'string') {
    if (entryId !== `tweet-${focalId}`) return false;
    ours = true;
  }
  const kind = str(o.__typename) || str(o.itemType);
  if (kind === 'Tweet' || kind === 'TweetWithVisibilityResults') return false;
  if (ours && HIDDEN_POST_KINDS.has(kind)) return true;
  const result = obj(o.result);
  if (result && o.rest_id === focalId && HIDDEN_POST_KINDS.has(str(result.__typename))) return true;
  return Object.values(o).some((value) => hiddenUnder(value, ours, focalId, depth + 1));
}

export function isMissingOnX(results: XGraphqlResult[], wanted: string): boolean {
  return results.some(({ variables, data }) => {
    const answer = obj(data);
    if (!answer) return false;
    if (typeof variables.restId === 'string') {
      if (variables.restId !== wanted) return false;
      const post = obj(answer.tweet_result_by_rest_id);
      return Boolean(post) && post?.rest_id === variables.restId && !obj(post?.result);
    }
    return typeof variables.screenName === 'string' && variables.screenName.toLowerCase() === wanted.toLowerCase()
      && Object.keys(answer).length === 0;
  });
}

export function isHiddenPost(results: XGraphqlResult[], focalId: string): boolean {
  return results.some((result) => isAboutPost(result, focalId)
    && hiddenUnder(result.data, result.variables.restId === focalId, focalId, 0));
}
