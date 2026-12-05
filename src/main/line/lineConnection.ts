import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createLineMcpServer } from './lineMcpServer';
import { getSharedLineAccounts, resetSharedLineService } from './sharedService';

export async function connectLineMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  const connection = await connectInProcess(createLineMcpServer(getSharedLineAccounts()), clientName, clientVersion);
  return {
    client: connection.client,
    close: async () => {
      await connection.close();
      resetSharedLineService();
    },
  };
}
