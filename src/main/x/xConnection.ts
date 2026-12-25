import { readAccountPosts, readPostThread, readXTrends, searchXPosts, type XRead } from '../flow/skills/xReader';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createXMcpServer, type XServiceLike } from './xMcpServer';

function unlessLimited<T>({ value, status }: XRead<T>): T | null {
  if (value === null && status === 429) throw new Error('X is limiting how often it answers right now (HTTP 429). Try again in a few minutes.');
  return value;
}

const service: XServiceLike = {
  search: searchXPosts,
  accountPosts: async (handle, limit) => unlessLimited(await readAccountPosts(handle, limit)),
  thread: async (ref) => unlessLimited(await readPostThread(ref)),
  trends: readXTrends,
};

export async function connectXMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createXMcpServer(service), clientName, clientVersion);
}
