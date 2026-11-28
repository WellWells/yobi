/**
 * In-process MCP server exposing Zhihu reading as tools for `/agent`.
 *
 * Takes an injected reader; the real one, which reads zhihu.com with the user's sign-in, is wired
 * in zhihuConnection.ts. Zhihu's search is not one of them: its request is signed by the page.
 */
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { parseZhihuUrl, type ZhihuLink } from '../../shared/linkSites/zhihuLinks';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { localIso } from '../x/xMcpServer';
import type { XMedia, XPost, XThread } from '../flow/skills/xPosts';
import type { ZhihuHotQuestion } from '../flow/skills/zhihuHot';

export const ZHIHU_SERVER_NAME = 'Zhihu';

export interface ZhihuRead {
  thread: XThread;
  /** Whether Yobi holds a Zhihu sign-in, which is what shows more than a visitor gets. */
  signedIn: boolean;
}

export interface ZhihuServiceLike {
  /** The item at a Zhihu link with its comments (a question's: its answers); throws what the person can act on. */
  read: (link: ZhihuLink, signal?: AbortSignal) => Promise<ZhihuRead>;
  /**
   * A question and up to `limit` of its answers, whole when signed in. `pages`: how many pages the
   * call still has time for (2, the sign-in's then a visitor's; 1 after an answer's page was read).
   */
  answers: (question: ZhihuLink, limit: number, signal?: AbortSignal, pages?: 1 | 2) => Promise<ZhihuRead>;
  /** An answer's link with its question (`/question/<q>/answer/<a>`), for an `/answer/<a>` link that names none. */
  answerLink: (answer: ZhihuLink, signal?: AbortSignal) => Promise<string>;
  /** The hot list in Zhihu's order, the same signed in or out. */
  hot: (signal?: AbortSignal) => Promise<ZhihuHotQuestion[]>;
}

const COMMENTS_MAX = 60;
const COMMENTS_DEFAULT = 30;
/** Answers run to thousands of characters each. */
const ANSWERS_MAX = 20;
const ANSWERS_DEFAULT = 5;
const HOT_MAX = 50;
const HOT_DEFAULT = 20;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

export const ZHIHU_TOOLS: Tool[] = [
  {
    name: 'zhihu_hot',
    description:
      'Zhihu\'s hot list (知乎热榜): what people on Zhihu are talking about now, in rank order. Each question with its heat, answer count, opening and link; no sign-in needed. For what is new or trending on Zhihu; read a question\'s answers with zhihu_question_answers.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: `Max questions (default ${HOT_DEFAULT}, at most ${HOT_MAX}; Zhihu lists about 30)` },
      },
    },
    annotations: { title: 'Read Zhihu\'s hot list', ...READ_ONLY },
  },
  {
    name: 'zhihu_read_post',
    description:
      'Read one Zhihu (知乎) link: an answer, a column article, a pin (想法), a video (zvideo) or a question. Gives the whole text, author, time, photo and video URLs, and the first comments with their replies (a question: its first answers). Signed out, an article\'s comments, a pin\'s and video\'s first ones, and no comments on an answer; the Zhihu account signed in under Settings shows more.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The Zhihu URL (www.zhihu.com/question/<id>/answer/<id>, /answer/<id>, /question/<id>, /pin/<id>, /zvideo/<id>, or zhuanlan.zhihu.com/p/<id>)' },
        max_comments: { type: 'number', description: `Max comments, replies included (default ${COMMENTS_DEFAULT}, at most ${COMMENTS_MAX})` },
      },
      required: ['url'],
    },
    annotations: { title: 'Read a Zhihu post', ...READ_ONLY },
  },
  {
    name: 'zhihu_question_answers',
    description:
      'Read a Zhihu (知乎) question and its answers in Zhihu\'s own order, each whole: author, time, votes, comment count, text, link. Takes a question link, or an answer link (its question is read). Signed out Zhihu shows the first 3 answers, cut when long; the Zhihu account signed in under Settings reads up to 20.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The question URL (https://www.zhihu.com/question/<id>) or an answer\'s' },
        limit: { type: 'number', description: `Max answers (default ${ANSWERS_DEFAULT}, at most ${ANSWERS_MAX}); long answers add up` },
      },
      required: ['url'],
    },
    annotations: { title: 'Read a Zhihu question\'s answers', ...READ_ONLY },
  },
];

function mediaView(media: XMedia): Record<string, unknown> {
  const video = media.variants[0];
  return { kind: media.kind, url: video?.url ?? media.image, ...(video ? { poster: media.image } : {}) };
}

function postView(post: XPost): Record<string, unknown> {
  return { author: post.name, time: localIso(post.createdAt), text: post.text, likes: post.likeCount, link: post.link };
}

function commentView(comment: XPost): Record<string, unknown> {
  const pictures = comment.media.length;
  return {
    author: comment.name, time: localIso(comment.createdAt), text: comment.text, likes: comment.likeCount,
    ...(comment.inReplyTo ? { reply: true } : {}),
    ...(pictures > 0 ? { pictures } : {}),
  };
}

function answerView(answer: XPost): Record<string, unknown> {
  return { ...postView(answer), comment_count: answer.replyCount };
}

function hotView({ title, link, heat, answerCount, excerpt }: ZhihuHotQuestion, index: number): Record<string, unknown> {
  return { rank: index + 1, title, heat, answer_count: answerCount, ...(excerpt ? { excerpt } : {}), link };
}

function limitOf(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(Math.floor(value), max)) : fallback;
}

/** Why fewer comments than there are were read, when the sign-in is the reason; "" otherwise. */
function commentsNote(read: number, total: number, signedIn: boolean): string {
  if (read >= total) return '';
  if (!signedIn) return 'Zhihu shows visitors only some comments, and none under an answer; the user can sign in under Settings › Connectors › Zhihu.';
  return read === 0 ? 'Zhihu gave no comments this time. If it keeps happening the sign-in may have ended: the user can sign in again under Settings › Connectors › Zhihu.' : '';
}

/** The question a question's or an answer's link names; null for an answer link without one (`/answer/<id>`). */
function questionOf(link: ZhihuLink | null): ZhihuLink | null {
  if (link?.kind === 'question') return link;
  return link?.kind === 'answer' && link.url.includes('/question/') ? parseZhihuUrl(link.url.replace(/\/answer\/.*$/, '')) : null;
}

/** The question of an answer whose link (`/answer/<id>`) does not name it, off the answer's page. */
async function questionFor(service: ZhihuServiceLike, link: ZhihuLink | null, signal?: AbortSignal): Promise<ZhihuLink | null> {
  if (link?.kind !== 'answer') return null;
  return questionOf(parseZhihuUrl(await service.answerLink(link, signal)));
}

function answersView({ thread, signedIn }: ZhihuRead, limit: number): Record<string, unknown> {
  const answers = thread.replies.slice(0, limit);
  const fewer = !signedIn && answers.length < Math.min(limit, thread.focal.replyCount);
  return {
    question: postView(thread.focal),
    answer_count: Math.max(thread.focal.replyCount, thread.replies.length),
    answers_read: answers.length,
    answers: answers.map(answerView),
    ...(fewer ? { answers_note: 'Zhihu shows visitors only the first answers; the user can sign in under Settings › Connectors › Zhihu.' } : {}),
  };
}

async function dispatch(service: ZhihuServiceLike, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  if (name === 'zhihu_hot') {
    const questions = await service.hot(signal);
    return { questions: questions.slice(0, limitOf(args.limit, HOT_DEFAULT, 1, HOT_MAX)).map(hotView) };
  }
  const raw = typeof args.url === 'string' ? args.url.trim() : '';
  const link = raw ? parseZhihuUrl(raw) : null;
  if (name === 'zhihu_question_answers') {
    const named = questionOf(link);
    const question = named ?? await questionFor(service, link, signal);
    if (!question) throw new Error(`Not a Zhihu question URL: '${raw}'. Expected https://www.zhihu.com/question/<id> or an answer under it.`);
    const limit = limitOf(args.limit, ANSWERS_DEFAULT, 1, ANSWERS_MAX);
    // An answer's page read for its question took one of the call's two pages.
    return answersView(await service.answers(question, limit, signal, named ? 2 : 1), limit);
  }
  if (name !== 'zhihu_read_post') throw new Error(`Unknown tool: ${name}`);
  if (!link) {
    throw new Error(`Not a Zhihu post URL: '${raw}'. Expected an answer, question, pin or video on www.zhihu.com, or zhuanlan.zhihu.com/p/<id>.`);
  }
  const read = await service.read(link, signal);
  if (link.kind === 'question') return answersView(read, ANSWERS_DEFAULT);
  const { focal, replies } = read.thread;
  const comments = replies.slice(0, limitOf(args.max_comments, COMMENTS_DEFAULT, 0, COMMENTS_MAX));
  const note = commentsNote(replies.length, focal.replyCount, read.signedIn);
  return {
    kind: link.kind,
    post: postView(focal),
    media: (focal.media.length > 0 ? focal.media : focal.quoteMedia).map(mediaView),
    comment_count: Math.max(focal.replyCount, replies.length),
    comments_read: comments.length,
    comments: comments.map(commentView),
    ...(note ? { comments_note: note } : {}),
  };
}

export function createZhihuMcpServer(service: ZhihuServiceLike): ToolServer {
  return createToolServer({
    name: ZHIHU_SERVER_NAME,
    tools: ZHIHU_TOOLS,
    dispatch: (name, args, signal) => dispatch(service, name, args, signal),
  });
}
