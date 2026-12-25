import type { IncomingChatMessage } from '../flow/messageTriggers';
import { resolveLineAccount, type LineAccountInfo } from '../line/lineAccountResolve';
import { shownAccountName } from '../line/lineAccountShownName';
import { PC_ACCOUNT } from './accountKeys';
import { LineMessageSource, type LineMessageService, type LineMessageSourceDeps } from './messageSource';

export const LIST_AGAIN_MS = 60_000;

export interface LineMessageSourcesDeps extends Pick<LineMessageSourceDeps, 'scanTokens' | 'sentByYobi' | 'botUserId' | 'onLog' | 'watcher'> {
  connectorOn: () => boolean;
  pcOn: () => boolean;
  accounts: () => Promise<readonly LineAccountInfo[]>;
  service: (id: string) => Promise<LineMessageService>;
  heardAccounts: () => readonly string[];
  heardChats: (account: string) => string[];
  deliver: (message: IncomingChatMessage) => void;
  onOff: (names: readonly string[]) => void;
}

interface Heard {
  id: string;
  live: boolean;
  source: LineMessageSource;
}

function accountOf(name: string, accounts: readonly LineAccountInfo[]): LineAccountInfo | null {
  try {
    return resolveLineAccount(name, accounts);
  } catch {
    return null;
  }
}

export class LineMessageSources {
  private readonly heard = new Map<string, Heard>();
  private readonly means = new Map<string, string>();
  private ownIds: ReadonlySet<string> | null = null;
  private refreshing: Promise<void> = Promise.resolve();
  private listAgain: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: LineMessageSourcesDeps) {}

  refresh(automatic = false): Promise<void> {
    this.refreshing = this.refreshing.then(() => this.apply(automatic)).catch((err: unknown) => {
      this.deps.onLog(`[lineMessages] ${err instanceof Error ? err.message : String(err)}`);
    });
    return this.refreshing;
  }

  private async apply(automatic: boolean): Promise<void> {
    if (this.listAgain) clearTimeout(this.listAgain);
    this.listAgain = null;
    const names = this.deps.heardAccounts();
    for (const name of [...this.heard.keys()]) if (!names.includes(name)) this.letGo(name);
    if (names.length === 0 || !this.deps.connectorOn()) {
      for (const name of names) this.letGo(name);
      this.deps.onOff([]);
      return;
    }
    this.ownIds = null;
    const accounts = await this.list();
    if (names.includes('')) this.read('', null, automatic);
    if (!accounts) {
      this.deps.onOff(names.filter((name) => name !== '' && !this.heard.has(name)));
      return;
    }
    this.ownIds = accounts.every((account) => account.me) ? new Set(accounts.map((account) => account.me.toLowerCase())) : null;
    const off: string[] = [];
    for (const name of names.filter((n) => n !== '')) {
      const known = accountOf(name, accounts);
      this.means.set(name, known?.id ?? '');
      const account = known && !known.signedOut && !known.ended ? known : null;
      if (this.heard.get(name)?.id !== account?.id) this.letGo(name);
      if (account) this.read(name, account, automatic);
      else off.push(name);
    }
    this.deps.onOff(off);
  }

  private async list(): Promise<readonly LineAccountInfo[] | null> {
    try {
      return await this.deps.accounts();
    } catch (err: unknown) {
      this.deps.onLog(`[lineMessages] could not list the LINE accounts, trying again in ${LIST_AGAIN_MS / 1000} s: ${err instanceof Error ? err.message : String(err)}`);
      this.listAgain = setTimeout(() => { void this.refresh(true); }, LIST_AGAIN_MS);
      return null;
    }
  }

  private read(name: string, account: LineAccountInfo | null, automatic: boolean): void {
    let heard = this.heard.get(name);
    if (!heard) {
      heard = this.make(name, account);
      this.heard.set(name, heard);
    }
    void heard.source.refresh(automatic);
  }

  private letGo(name: string): void {
    const heard = this.heard.get(name);
    if (!heard) return;
    this.heard.delete(name);
    heard.live = false;
    void heard.source.refresh(true);
  }

  private make(name: string, account: LineAccountInfo | null): Heard {
    const { deps } = this;
    const id = account?.id ?? PC_ACCOUNT;
    const own = account !== null && account.kind !== 'pc';
    const heard: Heard = {
      id,
      live: true,
      source: new LineMessageSource({
        enabled: () => deps.connectorOn() && (own || deps.pcOn()),
        ...(name ? { account: name } : {}),
        ...(own ? { name: shownAccountName(account), openChats: false } : {}),
        ownIds: () => this.ownIds,
        service: () => deps.service(id),
        scanTokens: own ? async () => [] : deps.scanTokens,
        sentByYobi: deps.sentByYobi,
        ...(deps.botUserId ? { botUserId: deps.botUserId } : {}),
        heard: () => (heard.live ? deps.heardChats(name) : []),
        deliver: (message) => {
          if (heard.live) deps.deliver({ ...message, accountId: id, accountMoved: () => (this.means.get(name) ?? id) !== id });
        },
        onLog: deps.onLog,
        ...(deps.watcher ? { watcher: deps.watcher } : {}),
      }),
    };
    return heard;
  }
}
