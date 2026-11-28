import { randomUUID } from 'node:crypto';
import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parsePx500Url, type Px500Link } from '../../../shared/linkSites/px500Links';
import { FlowUserError } from '../userError';
import { arr, obj, str, type Json } from './jsonPick';
import { px500Comments, px500Group, px500Photo } from './px500Posts';
import type { PostLink, SiteReadOptions } from './postReader';
import { stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads a 500px photo or photo group signed out, through the GraphQL API the site's own pages call
 * (the page itself is an empty shell). The API wants an anonymous device id, which the site's pages
 * make up for every new visitor: each read makes its own, and keeps nothing. Comments are a request
 * of their own, so a change to them never costs the post.
 */

const API = 'https://api-neo.500px.com/graphql';
const API_HOST = new URL(API).hostname;
const stayOnApi = stayOnHosts('500px', (host) => host === API_HOST);

/** Top-level comments asked for, in the one page read; each comes with its first reply. */
const COMMENT_PAGE = 100;
/** What the API says of an id that names nothing. */
const UNKNOWN_ID = 'BAD_USER_INPUT';

const PHOTO_FIELDS = 'id uploader { username displayName } title description uploadedAt urls { size_600 size_1024 size_2048 size_4k } '
  + 'width height locationText camera lens aperture focalLength shutterSpeed iso hideExif likeCount commentCount isPrivate isInReview isDeleted';
const PHOTO_QUERY = `query readPhoto($id: ID!) { post: getPhotoById(id: $id) { ${PHOTO_FIELDS} } }`;
const LEGACY_QUERY = `query readLegacyPhoto($id: String!) { post: getPhotoByLegacyId(legacyId: $id) { ${PHOTO_FIELDS} } }`;
const GROUP_QUERY = 'query readGroup($id: ID!) { post: getPhotoGroupById(id: $id) { id uploader { username displayName } title description '
  + 'createdAt likeCount commentCount isPrivate isInReview isDeleted } photos: getPhotosByGroupId(groupId: $id) { id title description '
  + 'width height urls { size_600 size_1024 size_2048 size_4k } isPrivate isInReview isDeleted } }';
const COMMENT_FIELDS = 'id content createdAt creator { username displayName } mentionedUsers { id displayName } '
  + 'likeCount replyCount parentId isHidden isInReview';
const commentsQuery = (type: 'PHOTO' | 'PHOTO_GROUP'): string => 'query readComments($id: ID!, $first: Int!) { '
  + `page: pageComments(resourceId: $id, resourceType: ${type}, first: $first) { edges { node { ${COMMENT_FIELDS} replies { ${COMMENT_FIELDS} } } } } }`;

const POST_QUERIES: Record<Px500Link['kind'], string> = { photo: PHOTO_QUERY, legacy: LEGACY_QUERY, group: GROUP_QUERY };

interface Answer {
  status: number;
  /** The answer's `data`; undefined when it has none, or is not the API's JSON at all. */
  data?: Json;
  /** The `extensions.code` of each error it names. */
  codes: string[];
}

function parseJson(text: string): Json | undefined {
  try {
    return obj(JSON.parse(text));
  } catch {
    return undefined;
  }
}

async function ask(query: string, variables: Json, deviceId: string, signal: AbortSignal | undefined): Promise<Answer> {
  const { status, text } = await fetchRawResponse(API, {
    headers: {
      'User-Agent': userAgentForUrl(API),
      Accept: 'application/json',
      'x-500px-platform': 'Web',
      'x-500px-device-id': deviceId,
    },
    post: { contentType: 'application/json', body: JSON.stringify({ query, variables }) },
    validateRedirectHost: stayOnApi,
    signal,
  });
  const body = parseJson(text);
  return {
    status,
    data: obj(body?.data),
    codes: arr(body?.errors).map((raw) => str(obj(obj(raw)?.extensions)?.code) || 'UNKNOWN'),
  };
}

function unreadable(link: Px500Link, answer: Answer): FlowUserError {
  const why = `HTTP ${answer.status}${answer.codes.length > 0 ? `, ${answer.codes.join(', ')}` : ''}`;
  return new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, `500px answered something other than a post (${why}; the site may have changed its API)`);
}

/** The status that says why an answer holds no post, or the error for one that is not understood. */
function noPost(link: Px500Link, answer: Answer): number {
  const { status, data, codes } = answer;
  if (codes.length > 0 && codes.every((code) => code === UNKNOWN_ID)) return 404;
  if (status === 200 && codes.length === 0 && data?.post === null) return 404;
  // A 404 is the API having moved, not a post that is gone.
  if (status === 200 || status === 400 || status === 404) throw unreadable(link, answer);
  return status;
}

/** The first page of comments; none when they cannot be read. */
async function readComments(link: Px500Link, focal: XPost, nodeId: string, deviceId: string, signal: AbortSignal | undefined): Promise<XPost[]> {
  try {
    const query = commentsQuery(link.kind === 'group' ? 'PHOTO_GROUP' : 'PHOTO');
    const { status, data, codes } = await ask(query, { id: nodeId, first: COMMENT_PAGE }, deviceId, signal);
    const page = obj(data?.page);
    if (page) return px500Comments(page, focal.link);
    sendLog(`📷 [500px] Comments unreadable (HTTP ${status}${codes.length > 0 ? `, ${codes.join(', ')}` : ''})`);
  } catch (err) {
    // A Stop is not an unreadable comment list: it ends the read.
    signal?.throwIfAborted();
    sendLog(`📷 [500px] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return [];
}

/**
 * The photo or group and, when `comments`, its newest comments; `value` null when there is none
 * (404 for an id that names nothing, or a post withheld from visitors). `signal` (a flow's Stop)
 * aborts the request in flight and ends the read.
 */
export async function readPx500Thread(post: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parsePx500Url(post.url);
  if (!link) return { status: 400, value: null };
  const deviceId = randomUUID();
  const answer = await ask(POST_QUERIES[link.kind], { id: link.id }, deviceId, signal);
  const found = obj(answer.data?.post);
  if (!found) {
    const status = noPost(link, answer);
    sendLog(`📷 [500px] ${link.kind} ${link.id} not shown (HTTP ${answer.status}${answer.codes.length > 0 ? `, ${answer.codes.join(', ')}` : ''})`);
    return { status, value: null };
  }
  const nodeId = str(found.id);
  const photos = answer.data?.photos;
  // A group without its pictures is half an answer, not an album of words.
  if (!nodeId || (link.kind === 'group' && !Array.isArray(photos))) throw unreadable(link, answer);
  const focal = link.kind === 'group' ? px500Group(found, arr(photos)) : px500Photo(found);
  if (!focal) {
    sendLog(`📷 [500px] ${link.kind} ${link.id} is deleted, private or under review`);
    return { status: 404, value: null };
  }
  const replies = comments && focal.replyCount > 0 ? await readComments(link, focal, nodeId, deviceId, signal) : [];
  sendLog(`📷 [500px] Read — ${focal.media.length} photo(s), ${replies.length} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
