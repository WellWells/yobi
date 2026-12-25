import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { twDataDir, twDataStore } from '../twData/twDataStore';
import { createLifeMcpServer } from './lifeMcpServer';

export function connectLifeMcp(name: string, version: string): Promise<InProcessConnection> {
  const server = createLifeMcpServer({ store: twDataStore(), archiveDir: twDataDir() });
  return connectInProcess(server, name, version);
}
