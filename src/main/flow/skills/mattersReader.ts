import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parseMattersUrl, type MattersLookup } from '../../../shared/linkSites/mattersLinks';
import { isMattersPaywalled, mattersAnswer, mattersCommentPage, mattersPost } from './mattersPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const API = 'https://server.matters.town/graphql';
const API_HOST = new URL(API).hostname;
const MAX_COMMENTS = 40;
const MAX_COMMENT_PAGES = 3;

const POST_FIELDS = 'fragment Post on Article { shortHash title summary createdAt state access { type } content '
  + 'tags { content } author { userName displayName } commentCount appreciationsReceivedTotal }';
const BY_INPUT = `query ($input: ArticleInput!) { article(input: $input) { ...Post } } ${POST_FIELDS}`;
const BY_ID = `query ($id: ID!) { node(input: { id: $id }) { ... on Article { ...Post } } } ${POST_FIELDS}`;
const COMMENT_FIELDS = 'fragment Said on Comment { id state createdAt upvotes content author { userName displayName } }';
const COMMENTS = 'query ($shortHash: String!, $after: String) { article(input: { shortHash: $shortHash }) { '
  + 'comments(input: { first: 20, sort: newest, after: $after, filter: { parentComment: null } }) { '
  + 'totalCount pageInfo { hasNextPage endCursor } edges { node { ...Said '
  + 'comments(input: { first: 10, sort: oldest }) { edges { node { ...Said replyTo { author { displayName } } } } } '
  + `} } } } } ${COMMENT_FIELDS}`;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function articleNodeId(number: string): string {
  return Buffer.from(`Article:${number}`).toString('base64');
}

function articleQuery(lookup: MattersLookup): { query: string; variables: Record<string, unknown> } {
  if ('articleNumber' in lookup) return { query: BY_ID, variables: { id: articleNodeId(lookup.articleNumber) } };
  return { query: BY_INPUT, variables: { input: lookup } };
}

async function ask(query: string, variables: Record<string, unknown>, signal: AbortSignal | undefined): Promise<{ status: number; answer: unknown }> {
  const { status, text } = await fetchRawResponse(API, {
    headers: { 'User-Agent': userAgentForUrl(API), Accept: 'application/json' },
    post: { contentType: 'application/json', body: JSON.stringify({ query, variables }) },
    validateRedirectHost: stayOnHosts('Matters', (to) => to.toLowerCase() === API_HOST),
    signal,
  });
  return { status, answer: parseJson(text) };
}

async function readComments(focal: XPost, signal: AbortSignal | undefined): Promise<XPost[]> {
  const read: XPost[] = [];
  let after: string | null = null;
  try {
    for (let page = 1; page <= MAX_COMMENT_PAGES && read.length < MAX_COMMENTS; page++) {
      const { status, answer } = await ask(COMMENTS, { shortHash: focal.id, after }, signal);
      const list = status === 200 ? mattersCommentPage(answer, focal.link, focal.author) : null;
      if (!list?.read) {
        sendLog(`📰 [Matters] Comments not shown (HTTP ${status})`);
        break;
      }
      read.push(...list.comments);
      if (!list.after) break;
      after = list.after;
    }
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📰 [Matters] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return read.slice(0, MAX_COMMENTS);
}

export async function readMattersThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parseMattersUrl(url);
  if (!link) return { status: 400, value: null };
  const { query, variables } = articleQuery(link.lookup);
  const { status, answer } = await ask(query, variables, signal);
  if (status !== 200) {
    sendLog(`📰 [Matters] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const found = mattersAnswer(answer);
  if (found.kind === 'missing') return { status: 404, value: null };
  const focal = found.kind === 'article' ? mattersPost(found.node) : null;
  if (!focal) {
    sendLog(`📰 [Matters] ${link.id}: the API's answer holds no article the reader knows (${found.kind === 'unknown' ? found.why : 'empty'}; the site may have changed its API)`);
    return { status: 200, value: null };
  }
  if (found.kind === 'article' && isMattersPaywalled(found.node)) sendLog(`📰 [Matters] ${focal.id} is for a circle's members: its title and summary only`);
  const replies = comments && focal.replyCount > 0 ? await readComments(focal, signal) : [];
  sendLog(`📰 [Matters] Read ${focal.id} — ${focal.text.length} characters, ${focal.media.length} photo(s), ${replies.length} of ${focal.replyCount} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
