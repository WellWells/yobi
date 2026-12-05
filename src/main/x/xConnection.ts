import { readAccountPosts, readPostThread, readXTrends, searchXPosts } from '../flow/skills/xReader';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createXMcpServer, type XServiceLike } from './xMcpServer';

const service: XServiceLike = {
  search: searchXPosts,
  accountPosts: async (handle, limit) => (await readAccountPosts(handle, limit)).value,
  thread: async (ref) => (await readPostThread(ref)).value,
  trends: readXTrends,
};

export async function connectXMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createXMcpServer(service), clientName, clientVersion);
}
