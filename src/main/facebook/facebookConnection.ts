import { readFacebookThread } from '../flow/skills/facebookReader';
import type { XThread } from '../flow/skills/xPosts';
import { createFacebookMcpServer, type FacebookServiceLike } from './facebookMcpServer';
import { readFacebookFriendsList, readFacebookList } from './facebookFeedReader';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';

const READ_BUDGET_MS = 90_000;

async function read(url: string, maxComments: number, replies = false, signal?: AbortSignal): Promise<XThread> {
  const page = await readFacebookThread(url, { comments: true, maxComments, replies, deadline: Date.now() + READ_BUDGET_MS, signal });
  if (page.value) return page.value;
  throw new Error(page.status === 404
    ? `Facebook post not found (HTTP 404): ${url}`
    : `Facebook showed no post at ${url} (HTTP ${page.status}): deleted, not shared with this account, or the page changed.`);
}

const service: FacebookServiceLike = {
  read,
  list: (url, max, signal) => readFacebookList(url, max, signal),
  friends: (max, signal) => readFacebookFriendsList(max, signal),
};

export async function connectFacebookMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createFacebookMcpServer(service), clientName, clientVersion);
}
