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

async function accountAnswers(question: ZhihuLink, limit: number, signal?: AbortSignal): Promise<XThread | null> {
  try {
    return await readZhihuAnswers(question, limit, signal);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📘 [Zhihu] Signed-in answers unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function answers(question: ZhihuLink, limit: number, signal?: AbortSignal, pages: 1 | 2 = 2): Promise<ZhihuRead> {
  const account = await signedIn();
  const thread = account ? await accountAnswers(question, limit, signal) : null;
  if (thread) return { thread, signedIn: true };
  if (account && pages < 2) throw new Error(`Zhihu's signed-in page showed none of this question: ${question.url}. Try again later.`);
  const page = await readZhihuPage(question, { account: false, comments: true, signal });
  if (page.state === 'post') return { thread: page.thread, signedIn: account };
  throw notRead(question, page);
}

function notRead(link: ZhihuLink, page: ZhihuNoPost): Error {
  if (page.state === 'signIn') {
    return new Error(`Zhihu shows this ${link.kind} to signed-in accounts only: ${link.url}. The user can sign in under Settings › Connectors › Zhihu.`);
  }
  return noItem(link.url, page.state === 'missing' ? 404 : page.state === 'wall' ? page.status : 200);
}

async function answerLink(answer: ZhihuLink, signal?: AbortSignal): Promise<string> {
  const page = await readZhihuAnswerQuestion(answer, signal);
  if (page.state === 'question') return zhihuUrl('answer', answer.id, page.id);
  throw notRead(answer, page);
}

const service: ZhihuServiceLike = { read, answers, answerLink, hot: readZhihuHot };

export async function connectZhihuMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createZhihuMcpServer(service), clientName, clientVersion);
}
