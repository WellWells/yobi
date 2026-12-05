import { facebookHandleOf, isFacebookHost } from '../../../shared/facebookLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XPost } from './xPosts';

export const COMMENTS_QUERY = 'CommentsListComponentsPaginationQuery';
const QUERY_MODULE_RE = new RegExp(`__d\\("${COMMENTS_QUERY}_facebookRelayOperation",\\[\\],\\(function\\([^)]*\\)\\{[a-z]\\.exports="(\\d{6,25})"`);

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

const PROVIDED_RE = new RegExp(`name:"${COMMENTS_QUERY}",operationKind:"query",text:null,providedVariables:\\{([^}]*)\\}`);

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

export function readCommentsQuery(js: string): CommentsQuery | null {
  const id = QUERY_MODULE_RE.exec(js)?.[1];
  if (!id) return null;
  const provided = PROVIDED_RE.exec(js)?.[1] ?? '';
  const providers = [...provided.matchAll(/__relay_internal__pv__(\w+?)relayprovider:/g)].map((match) => match[1]);
  return { id, providers };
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
    ...providedVariables(request.query.providers),
  };
  return new URLSearchParams({
    av: request.user,
    __user: request.user,
    __a: '1',
    ...(request.tokens.dtsg ? { fb_dtsg: request.tokens.dtsg } : {}),
    lsd: request.tokens.lsd,
    fb_api_caller_class: 'RelayModern',
    fb_api_req_friendly_name: COMMENTS_QUERY,
    server_timestamps: 'true',
    variables: JSON.stringify(variables),
    doc_id: request.query.id,
  }).toString();
}

export interface CommentPage {
  comments: XPost[];
  cursor: string;
}

function countOf(value: unknown): number {
  const text = str(value).replace(/,/g, '');
  const match = /^(\d+(?:\.\d+)?)([KkMm])?$/.exec(text);
  if (!match) return num(value);
  const scale = match[2] ? (match[2].toLowerCase() === 'k' ? 1_000 : 1_000_000) : 1;
  return Math.round(Number(match[1]) * scale);
}

function commentLink(node: Json, postLink: string): string {
  const url = str(obj(node.feedback)?.url);
  try {
    return isFacebookHost(new URL(url).hostname) ? url : postLink;
  } catch {
    return postLink;
  }
}

function readComment(value: unknown, postLink: string): XPost | null {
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
    inReplyTo: '',
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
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
  for (const line of text.split('\n')) {
    let body: unknown;
    try {
      body = JSON.parse(line);
    } catch {
      continue;
    }
    const comments = obj(obj(obj(obj(obj(body)?.data)?.node)?.comment_rendering_instance_for_feed_location)?.comments);
    if (!comments) continue;
    const pageInfo = obj(comments.page_info);
    return {
      comments: arr(comments.edges).map((edge) => readComment(obj(edge)?.node, postLink)).filter((c): c is XPost => c !== null),
      cursor: pageInfo?.has_next_page === true ? str(pageInfo.end_cursor) : '',
    };
  }
  return null;
}
