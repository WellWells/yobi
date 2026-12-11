import { facebookHandleOf, isFacebookHost } from '../../../shared/facebookLinks';
import { countOf } from './facebookFeed';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XPost } from './xPosts';

export const COMMENTS_QUERY = 'CommentsListComponentsPaginationQuery';
export const REPLIES_QUERY = 'Depth1CommentsListPaginationQuery';

function queryModuleRe(name: string): RegExp {
  return new RegExp(`__d\\("${name}_facebookRelayOperation",\\[\\],\\(function\\([^)]*\\)\\{[a-z]\\.exports="(\\d{6,25})"`);
}

export const ALL_COMMENTS = 'RANKED_UNFILTERED_CHRONOLOGICAL_REPLIES_INTENT_V1';

export interface PageTokens {
  lsd: string;
  dtsg: string;
}

export function readPageTokens(html: string): PageTokens {
  return {
    lsd: /"LSD",\[\],\{"token":"([^"]+)"/.exec(html)?.[1] ?? '',
    dtsg: /"DTSGInitialData",\[\],\{"token":"([^"]+)"/.exec(html)?.[1] ?? '',
  };
}

export function readBundleUrls(html: string): string[] {
  const flat = html.replace(/&amp;/g, '&');
  const urls = [
    ...[...flat.matchAll(/<link[^>]+href="(https:\/\/static\.[a-z0-9.-]+\.fbcdn\.net\/rsrc\.php\/[^"]+)"[^>]*>/g)].map((m) => m[1]),
    ...[...flat.matchAll(/<script[^>]+src="(https:\/\/static\.[a-z0-9.-]+\.fbcdn\.net\/rsrc\.php\/[^"]+)"/g)].map((m) => m[1]),
  ];
  return [...new Set(urls)];
}

function providedRe(name: string): RegExp {
  return new RegExp(`name:"${name}",operationKind:"query",text:null,providedVariables:\\{([^}]*)\\}`);
}

const PROVIDER_VALUES: Readonly<Record<string, unknown>> = {
  CometUFICommentAutoTranslationType: 'AUTO_TRANSLATE',
  CometUFICommentAvatarStickerAnimatedImage: false,
  CometUFICommentActionLinksRewriteEnabled: true,
  CometUFICommentActionLinkStableIDs: false,
  IsWorkUser: false,
};

export interface CommentsQuery {
  id: string;
  providers: readonly string[];
}

export function readRelayQuery(js: string, name: string): CommentsQuery | null {
  const id = queryModuleRe(name).exec(js)?.[1];
  if (!id) return null;
  const provided = providedRe(name).exec(js)?.[1] ?? '';
  const providers = [...provided.matchAll(/__relay_internal__pv__(\w+?)relayprovider:/g)].map((match) => match[1]);
  return { id, providers };
}

export function readCommentsQuery(js: string): CommentsQuery | null {
  return readRelayQuery(js, COMMENTS_QUERY);
}

export function unknownProviders(query: CommentsQuery): string[] {
  return query.providers.filter((name) => !(name in PROVIDER_VALUES));
}

function providedVariables(providers: readonly string[]): Record<string, unknown> {
  const names = providers.length ? providers : Object.keys(PROVIDER_VALUES);
  return Object.fromEntries(names.map((name) => [`__relay_internal__pv__${name}relayprovider`, PROVIDER_VALUES[name] ?? false]));
}

export interface CommentsRequest {
  query: CommentsQuery;
  feedbackId: string;
  cursor: string;
  tokens: PageTokens;
  user: string;
  order: string;
}

interface RelayCall {
  name: string;
  query: CommentsQuery;
  tokens: PageTokens;
  user: string;
  variables: Record<string, unknown>;
}

function relayRequestBody(call: RelayCall): string {
  return new URLSearchParams({
    av: call.user,
    __user: call.user,
    __a: '1',
    ...(call.tokens.dtsg ? { fb_dtsg: call.tokens.dtsg } : {}),
    lsd: call.tokens.lsd,
    fb_api_caller_class: 'RelayModern',
    fb_api_req_friendly_name: call.name,
    server_timestamps: 'true',
    variables: JSON.stringify({ ...call.variables, ...providedVariables(call.query.providers) }),
    doc_id: call.query.id,
  }).toString();
}

export interface CommentThread {
  commentId: string;
  feedbackId: string;
  expansionToken: string;
  replyCount: number;
}

export interface RepliesRequest {
  query: CommentsQuery;
  thread: CommentThread;
  cursor: string;
  tokens: PageTokens;
  user: string;
}

export function repliesRequestBody(request: RepliesRequest): string {
  return relayRequestBody({
    name: REPLIES_QUERY,
    query: request.query,
    tokens: request.tokens,
    user: request.user,
    variables: {
      clientKey: null,
      expansionToken: request.thread.expansionToken || null,
      feedLocation: 'TAHOE',
      focusCommentID: null,
      repliesAfterCount: null,
      repliesAfterCursor: request.cursor || null,
      repliesBeforeCount: null,
      repliesBeforeCursor: null,
      scale: 1,
      useDefaultActor: false,
      id: request.thread.feedbackId,
    },
  });
}

export function commentsRequestBody(request: CommentsRequest): string {
  const variables = {
    commentsAfterCount: -1,
    commentsAfterCursor: request.cursor || null,
    commentsBeforeCount: null,
    commentsBeforeCursor: null,
    commentsIntentToken: request.order || null,
    feedLocation: 'TAHOE',
    focusCommentID: null,
    scale: 1,
    targetDialect: null,
    useDefaultActor: false,
    id: request.feedbackId,
  };
  return relayRequestBody({ name: COMMENTS_QUERY, query: request.query, tokens: request.tokens, user: request.user, variables });
}

export interface CommentPage {
  comments: XPost[];
  cursor: string;
  threads: CommentThread[];
}

function commentLink(node: Json, postLink: string): string {
  const url = str(obj(node.feedback)?.url);
  try {
    return isFacebookHost(new URL(url).hostname) ? url : postLink;
  } catch {
    return postLink;
  }
}

function readComment(value: unknown, postLink: string, inReplyTo = ''): XPost | null {
  const node = obj(value);
  const author = obj(node?.author);
  const text = str(obj(node?.body)?.text);
  const id = str(node?.legacy_fbid) || str(node?.id);
  if (!node || !id || !text) return null;
  const feedback = obj(node.feedback);
  return {
    id,
    author: facebookHandleOf(str(author?.url)),
    name: str(author?.name),
    createdAt: num(node.created_time) * 1_000,
    text,
    link: commentLink(node, postLink),
    image: '',
    replyCount: num(obj(feedback?.replies_fields)?.total_count),
    likeCount: countOf(obj(feedback?.reactors)?.count_reduced),
    inReplyTo,
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

function readThread(value: unknown, comment: XPost): CommentThread | null {
  const feedback = obj(obj(value)?.feedback);
  const feedbackId = str(feedback?.id);
  if (comment.replyCount <= 0 || !feedbackId) return null;
  return {
    commentId: comment.id,
    feedbackId,
    expansionToken: str(obj(feedback?.expansion_info)?.expansion_token),
    replyCount: comment.replyCount,
  };
}

function readEdges(edges: unknown, postLink: string, inReplyTo: string): Pick<CommentPage, 'comments' | 'threads'> {
  const comments: XPost[] = [];
  const threads: CommentThread[] = [];
  for (const edge of arr(edges)) {
    const node = obj(edge)?.node;
    const comment = readComment(node, postLink, inReplyTo);
    if (!comment) continue;
    comments.push(comment);
    const thread = readThread(node, comment);
    if (thread) threads.push(thread);
  }
  return { comments, threads };
}

function answerLines(text: string): unknown[] {
  return text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line) as unknown];
    } catch {
      return [];
    }
  });
}

export function isQueryError(text: string): boolean {
  try {
    const body = obj(JSON.parse(text.split('\n')[0]));
    return arr(body?.errors).length > 0 && !obj(obj(body?.data)?.node);
  } catch {
    return false;
  }
}

export function readCommentPage(text: string, postLink: string): CommentPage | null {
  for (const body of answerLines(text)) {
    const comments = obj(obj(obj(obj(obj(body)?.data)?.node)?.comment_rendering_instance_for_feed_location)?.comments);
    if (!comments) continue;
    const pageInfo = obj(comments.page_info);
    return {
      ...readEdges(comments.edges, postLink, ''),
      cursor: pageInfo?.has_next_page === true ? str(pageInfo.end_cursor) : '',
    };
  }
  return null;
}

export function readReplyPage(text: string, postLink: string, commentId: string): CommentPage | null {
  for (const body of answerLines(text)) {
    const replies = obj(obj(obj(obj(body)?.data)?.node)?.replies_connection);
    if (!replies) continue;
    const pageInfo = obj(replies.page_info);
    return {
      comments: readEdges(replies.edges, postLink, commentId).comments,
      cursor: pageInfo?.has_next_page === true ? str(pageInfo.end_cursor) : '',
      threads: [],
    };
  }
  return null;
}
