import { useEffect, useState } from 'react';
import { siteAccountApi } from '../api/electronApi';
import type { SiteAccount, SiteAccountStatus } from '../../../shared/types';

/**
 * The sign-in to `site` as main reports it (signed in, and for Netflix the profile and anything
 * to do); null until the first answer arrives.
 */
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

/** Signed in to `site` in Yobi's own session; null until the first answer arrives. */
export function useSiteAccountStatus(site: SiteAccount): boolean | null {
  return useSiteAccount(site)?.loggedIn ?? null;
}
