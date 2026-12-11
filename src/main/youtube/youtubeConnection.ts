import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createYoutubeMcpServer } from './youtubeMcpServer';
import { youtubeService } from './youtubeSource';

export async function connectYoutubeMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createYoutubeMcpServer(youtubeService()), clientName, clientVersion);
}
