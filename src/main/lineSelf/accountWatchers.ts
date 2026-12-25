import type { LineSelfService } from './runtime';
import type { LineSelfSender } from './sender';
import type { LineSelfWatcher } from './watcher';
import { PC_ACCOUNT } from './accountKeys';
import { botEnabledFor, pcInUse, type LineAccountsConfig } from '../../shared/lineAccountsConfig';
import type { LineAccountInfo } from '../line/lineAccountResolve';
import { shownAccountName } from '../line/lineAccountShownName';

export interface LineSelfAccountSource {
  id: string;
  name: string;
  service: () => Promise<LineSelfService>;
  scanTokens: () => Promise<string[]>;
  sendsAs?: () => Promise<{ id: string; service: () => Promise<LineSelfService> } | null>;
}

export interface LineSelfAccounts {
  list: LineSelfAccountSource[];
  scope: string;
  none?: 'botOff' | 'pcOff';
  partial?: true;
}

export function botAccountSources(
  accounts: readonly LineAccountInfo[],
  settings: LineAccountsConfig,
  make: (account: LineAccountInfo, name: string) => LineSelfAccountSource,
): LineSelfAccounts {
  const signedIn = accounts.filter((a) => !a.signedOut);
  const list = signedIn.filter((a) => botEnabledFor(settings, a.id)).map((a) => make(a, shownAccountName(a)));
  if (list.length > 0) return { list, scope: settings.scope };
  const none = signedIn.length > 0 ? 'botOff' : pcInUse(settings) ? undefined : 'pcOff';
  return { list, scope: settings.scope, ...(none ? { none } : {}) };
}

export interface LineSelfAccountLink extends LineSelfAccountSource {
  ownMid: string;
  ownName: string;
  sender: LineSelfSender;
  watcher: LineSelfWatcher;
  lend: <T>(use: (service: LineSelfService) => Promise<T>) => Promise<T>;
}

export function answeringOrder(ids: readonly string[], scope: string): string[] {
  if (!ids.includes(scope)) return [...ids];
  return [scope, ...ids.filter((id) => id !== scope)];
}

const MEMBERSHIP_TTL_MS = 60_000;

export interface GroupOwnersDeps {
  order: () => readonly string[];
  inGroup: (account: string, chatId: string) => Promise<boolean>;
  now?: () => number;
}

export class GroupOwners {
  private readonly known = new Map<string, { member: boolean; at: number }>();
  private readonly now: () => number;

  constructor(private readonly deps: GroupOwnersDeps) {
    this.now = deps.now ?? Date.now;
  }

  async answers(account: string, chatId: string): Promise<boolean> {
    const order = this.deps.order();
    if (order.length < 2) return true;
    for (const id of order) {
      if (id === account) return true;
      if (await this.member(id, chatId)) return false;
    }
    return true;
  }

  clear(): void {
    this.known.clear();
  }

  private async member(account: string, chatId: string): Promise<boolean> {
    const key = `${account}|${chatId}`;
    const cached = this.known.get(key);
    if (cached && this.now() - cached.at < MEMBERSHIP_TTL_MS) return cached.member;
    const member = await this.deps.inGroup(account, chatId).catch(() => null);
    if (member !== null) this.known.set(key, { member, at: this.now() });
    return member === true;
  }
}

export function lendFrom(id: string, service: () => Promise<LineSelfService>): LineSelfAccountLink['lend'] {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(use: (s: LineSelfService) => Promise<T>): Promise<T> => {
    const run = async (): Promise<T> => {
      const s = await service();
      try {
        return await use(s);
      } finally {
        s.endCall?.();
      }
    };
    if (id === PC_ACCOUNT) return run();
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
}

export function sendsOf(source: LineSelfAccountSource, own: LineSelfAccountLink['lend']): Pick<LineSelfService, 'send' | 'sendFiles'> {
  const lends = new Map<string, LineSelfAccountLink['lend']>();
  const through = async <T>(run: (service: LineSelfService, tokens?: () => Promise<string[]>) => Promise<T>): Promise<T> => {
    const other = await source.sendsAs?.();
    if (!other) return own((service) => run(service));
    const lend = lends.get(other.id) ?? lendFrom(other.id, other.service);
    lends.set(other.id, lend);
    return lend((service) => run(service, async () => []));
  };
  return {
    send: (req) => through((service, tokens) => service.send(tokens ? { ...req, tokens } : req)),
    sendFiles: (req) => through((service, tokens) => service.sendFiles(tokens ? { ...req, tokens } : req)),
  };
}

export function pcOnly(service: () => Promise<LineSelfService>, scanTokens: () => Promise<string[]>): LineSelfAccounts {
  return { list: [{ id: PC_ACCOUNT, name: PC_ACCOUNT, service, scanTokens }], scope: 'all' };
}
