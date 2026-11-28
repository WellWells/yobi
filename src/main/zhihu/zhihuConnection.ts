/**
 * Builds the live, in-process Zhihu MCP connection: the zhihu.com reader (its hidden window, on the
 * sign-in's partition when there is one) behind an McpServer, linked to an SDK Client over
 * InMemoryTransport (no network, no port). Loaded lazily by the registry. The agent's tools are the
 * owner's, so they read with the sign-in whenever there is one.
 */
import { readZhihuHot } from '../flow/skills/zhihuHot';
import { readZhihuAnswerQuestion, readZhihuAnswers, readZhihuPage, readZhihuThread, type ZhihuNoPost } from '../flow/skills/zhihuReader';
import type { XThread } from '../flow/skills/xPosts';
import { sendLog } from '../helpers';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { getSiteAccountStatus } from '../siteAccounts';
import { zhihuUrl, type ZhihuLink } from '../../shared/linkSites/zhihuLinks';
import { createZhihuMcpServer, type ZhihuRead, type ZhihuServiceLike } from './zhihuMcpServer';

async function signedIn(): Promise<boolean> {
  return getSiteAccountStatus('zhihu').catch(() => false);
}

function noItem(url: string, status: number): Error {
  if (status === 404) return new Error(`Zhihu has no such item (HTTP 404): ${url}`);
  if (status >= 400) return new Error(`Zhihu refused the page (HTTP ${status}): ${url}. Try again later.`);
  return new Error(`Zhihu showed nothing readable at ${url}: the link leads elsewhere, or the page changed.`);
}

async function read(link: ZhihuLink, signal?: AbortSignal): Promise<ZhihuRead> {
  const page = await readZhihuThread(link, { comments: true, signedIn: true, signal });
  if (!page.value) throw noItem(link.url, page.status);
  return { thread: page.value, signedIn: await signedIn() };
}

/** The answers on the sign-in's page; null when it showed none of the question. */
async function accountAnswers(question: ZhihuLink, limit: number, signal?: AbortSignal): Promise<XThread | null> {
  try {
    return await readZhihuAnswers(question, limit, signal);
  } catch (err) {
    // A Stop ends the read; a page that did not load is read as a visitor instead.
    signal?.throwIfAborted();
    sendLog(`📘 [Zhihu] Signed-in answers unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function answers(question: ZhihuLink, limit: number, signal?: AbortSignal, pages: 1 | 2 = 2): Promise<ZhihuRead> {
  const account = await signedIn();
  const thread = account ? await accountAnswers(question, limit, signal) : null;
  if (thread) return { thread, signedIn: true };
  // A page already read for this call (an answer's, for its question) leaves time for this one only.
  if (account && pages < 2) throw new Error(`Zhihu's signed-in page showed none of this question: ${question.url}. Try again later.`);
  // At most one more page, the visitor's: the call has to end inside its time limit.
  const page = await readZhihuPage(question, { account: false, comments: true, signal });
  if (page.state === 'post') return { thread: page.thread, signedIn: account };
  throw notRead(question, page);
}

/** Why a page that read no post read none. */
function notRead(link: ZhihuLink, page: ZhihuNoPost): Error {
  if (page.state === 'signIn') {
    return new Error(`Zhihu shows this ${link.kind} to signed-in accounts only: ${link.url}. The user can sign in under Settings › Connectors › Zhihu.`);
  }
  return noItem(link.url, page.state === 'missing' ? 404 : page.state === 'wall' ? page.status : 200);
}

/** An answer's long link, which names its question: read off a visitor's page, which names it even when its text is kept for accounts. */
async function answerLink(answer: ZhihuLink, signal?: AbortSignal): Promise<string> {
  const page = await readZhihuAnswerQuestion(answer, signal);
  if (page.state === 'question') return zhihuUrl('answer', answer.id, page.id);
  throw notRead(answer, page);
}

const service: ZhihuServiceLike = { read, answers, answerLink, hot: readZhihuHot };

export async function connectZhihuMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createZhihuMcpServer(service), clientName, clientVersion);
}
