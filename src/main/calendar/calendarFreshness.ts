import { sendLog } from '../helpers';
import { defaultClient, refreshCalDavAccount } from './calDavAccounts';
import { listDavAccounts } from './calDavStore';

export const CALENDAR_LIST_FRESH_MS = 60_000;
export const CALENDAR_LIST_WAIT_MS = 5_000;

export interface FreshnessAccount {
  id: string;
  username: string;
  unreadable: boolean;
}

export interface FreshnessDeps {
  accounts: () => FreshnessAccount[];
  refresh: (accountId: string) => Promise<boolean>;
  now: () => number;
}

export interface CalendarFreshness {
  freshen: () => Promise<string[]>;
  markFresh: (accountId: string) => void;
}

export function createCalendarFreshness(deps: FreshnessDeps): CalendarFreshness {
  const startedAt = new Map<string, number>();
  const running = new Map<string, Promise<boolean>>();

  function refreshOnce(accountId: string): Promise<boolean> {
    const current = running.get(accountId);
    if (current) return current;
    startedAt.set(accountId, deps.now());
    const job = deps.refresh(accountId)
      .catch(() => false)
      .finally(() => running.delete(accountId));
    running.set(accountId, job);
    return job;
  }

  function within(job: Promise<boolean>, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), ms);
      void job.then((ok) => {
        clearTimeout(timer);
        resolve(ok);
      });
    });
  }

  async function freshen(): Promise<string[]> {
    const outOfDate: string[] = [];
    const due: FreshnessAccount[] = [];
    for (const account of deps.accounts()) {
      if (account.unreadable) {
        outOfDate.push(account.username);
        continue;
      }
      const last = startedAt.get(account.id);
      if (running.has(account.id) || last === undefined || deps.now() - last >= CALENDAR_LIST_FRESH_MS) due.push(account);
    }
    await Promise.all(due.map(async (account) => {
      if (!await within(refreshOnce(account.id), CALENDAR_LIST_WAIT_MS)) outOfDate.push(account.username);
    }));
    return outOfDate;
  }

  return {
    freshen,
    markFresh: (accountId) => { startedAt.set(accountId, deps.now()); },
  };
}

let live: CalendarFreshness | null = null;

export function calendarFreshness(): CalendarFreshness {
  live ??= createCalendarFreshness({
    accounts: listDavAccounts,
    refresh: async (accountId) => (await refreshCalDavAccount(accountId, { client: defaultClient, log: sendLog })).ok,
    now: () => Date.now(),
  });
  return live;
}
