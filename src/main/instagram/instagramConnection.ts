import { readInstagramLink } from '../flow/skills/instagramYtdlp';
import type { XThread } from '../flow/skills/xPosts';
import { createInstagramMcpServer, type InstagramServiceLike } from './instagramMcpServer';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';

async function read(url: string, signal?: AbortSignal): Promise<XThread> {
  const page = await readInstagramLink(url, signal);
  if (page.value) return page.value;
  throw new Error(page.status === 404
    ? `Instagram post not found (HTTP 404): ${url}`
    : `Instagram showed no post at ${url} (HTTP ${page.status}): deleted, private, or the page changed.`);
}

const service: InstagramServiceLike = { read };

export async function connectInstagramMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createInstagramMcpServer(service), clientName, clientVersion);
}
