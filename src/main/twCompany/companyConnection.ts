import * as path from 'node:path';
import { app } from 'electron';
import { sendLog } from '../helpers';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { twDataDir } from '../twData/twDataStore';
import { createCompanyMcpServer } from './companyMcpServer';
import { COMPANY_DIR_NAME } from './companyPaths';
import { CompanyStore } from './companyStore';

let store: CompanyStore | undefined;
let users = 0;
let closing: Promise<void> | undefined;

function shutdown() {
  app.off('before-quit', shutdown);
  closing = store?.close();
  store = undefined;
}

export function companyStore(): CompanyStore {
  if (!store) {
    store = new CompanyStore({ dir: path.join(twDataDir(), COMPANY_DIR_NAME), log: sendLog });
    app.once('before-quit', shutdown);
  }
  return store;
}

export async function connectCompanyMcp(name: string, version: string): Promise<InProcessConnection> {
  await closing;
  const registry = companyStore();
  users++;
  let released = false;
  async function release() {
    if (released) return;
    released = true;
    if (--users === 0 && registry === store) shutdown();
    await closing;
  }
  try {
    const connection = await connectInProcess(createCompanyMcpServer({ store: registry }), name, version);
    return { client: connection.client, close: async () => { await release(); await connection.close(); } };
  } catch (error) {
    await release();
    throw error;
  }
}
