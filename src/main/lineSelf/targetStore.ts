import { getSharedLineAccounts, getSharedLineService } from '../line/sharedService';
import type { LineReader } from '../line/reader';
import { PC_ACCOUNT } from './accountKeys';

export interface LineAccountStore {
  openFresh: () => Promise<{ reader: LineReader; close: () => void }>;
}

export async function lineTargetStore(id: string): Promise<LineAccountStore> {
  if (!id || id === PC_ACCOUNT) return getSharedLineService();
  return getSharedLineAccounts().service(id);
}
