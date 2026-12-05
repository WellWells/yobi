import { readPttThread } from '../flow/skills/pttReader';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createPttMcpServer } from './pttMcpServer';
import { pttService } from './pttService';

export async function connectPttMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createPttMcpServer({ service: pttService(), readThread: readPttThread }), clientName, clientVersion);
}
