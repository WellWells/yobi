import { pcInUse } from '../../shared/lineAccountsConfig';
import { PcBacking } from './lineBacking';
import { LineAccountRegistry } from './lineAccounts';
import { LineService } from './lineService';
import { linePcFound } from './locator';
import { nativeAccounts } from './nativeAccountCalls';
import { lineFollowManager } from './lineFollows';

let shared: LineService | null = null;
let pcBacking: PcBacking | null = null;

async function pcSwitchedOn(): Promise<boolean> {
  return pcInUse((await import('../config')).config.lineAccounts);
}

export function getSharedLineService(): LineService {
  shared ??= new LineService(linePc());
  return shared;
}

function linePc(): PcBacking {
  pcBacking ??= new PcBacking(pcSwitchedOn);
  return pcBacking;
}

let accounts: LineAccountRegistry | null = null;

export function getSharedLineAccounts(): LineAccountRegistry {
  accounts ??= new LineAccountRegistry({
    nativeAccounts: () => nativeAccounts({ op: 'list' }),
    pcFound: linePcFound,
    pcIdentity: async () => {
      try {
        const reader = await getSharedLineService().getReader({ scan: false });
        const me = reader.myMid();
        const name = reader.displayNameOf(me);
        return { me, name: name === me ? '' : name };
      } catch {
        return null;
      }
    },
    config: async () => (await import('../config')).config.lineAccounts,
    saveConfig: async (next) => (await import('../config')).saveConfig({ lineAccounts: next }),
    pcService: () => getSharedLineService(),
    follows: () => lineFollowManager().status(),
    sync: (req) => lineFollowManager().sync(req),
    ensureFresh: (id) => lineFollowManager().ensureFresh(id),
    pcSignedOut: () => linePc().signedOut(),
  });
  return accounts;
}

export function linePcStaleSince(): Promise<number | null> {
  return linePc().staleSince();
}

export function resetSharedLineService(): void {
  shared?.reset();
  shared = null;
  accounts?.reset();
  accounts = null;
}
