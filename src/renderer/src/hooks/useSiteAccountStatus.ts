import { useEffect, useState } from 'react';
import { siteAccountApi } from '../api/electronApi';
import type { SiteAccount, SiteAccountStatus } from '../../../shared/types';

export function useSiteAccount(site: SiteAccount): SiteAccountStatus | null {
  const [status, setStatus] = useState<SiteAccountStatus | null>(null);

  useEffect(() => {
    let alive = true;
    void siteAccountApi.getStatuses().then((statuses) => {
      if (alive) setStatus(statuses.find((s) => s.site === site) ?? { site, loggedIn: false });
    });
    const unsubscribe = siteAccountApi.onStatusChanged((next) => {
      if (next.site === site) setStatus(next);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [site]);

  return status;
}

export function useSiteAccountStatus(site: SiteAccount): boolean | null {
  return useSiteAccount(site)?.loggedIn ?? null;
}
