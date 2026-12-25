import { powerMonitor } from 'electron';
import { errorText } from '../../shared/errorText';
import { sendLog } from '../helpers';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { twDataDir, twDataStore } from '../twData/twDataStore';
import { NewsStore } from './newsStore';
import { createStockMcpServer } from './stockMcpServer';
import { StockService } from './stockService';

const COLLECT_EVERY_MS = 60 * 60_000;

let service: StockService | null = null;

export function stockService(): StockService {
  service ??= new StockService(twDataStore(), new NewsStore(twDataDir()));
  return service;
}

export async function connectStockMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  const stocks = stockService();
  const collect = (): void => {
    stocks.collectNews().catch((err: unknown) => sendLog(`[tw-stock] announcements not collected: ${errorText(err)}`));
  };
  const connection = await connectInProcess(createStockMcpServer(stocks), clientName, clientVersion);
  collect();
  const timer = setInterval(collect, COLLECT_EVERY_MS);
  powerMonitor.on('resume', collect);
  return {
    client: connection.client,
    close: async () => {
      clearInterval(timer);
      powerMonitor.off('resume', collect);
      await connection.close();
    },
  };
}
