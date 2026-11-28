import React, { useEffect, useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { LogIn, LogOut, UserRoundPen } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { StatusLine } from '../../../../components/StatusLine';
import { WebDialog } from '../../../../components/WebDialog';
import { netflixBrowserApi, siteAccountApi } from '../../../../api/electronApi';
import { useSiteAccount } from '../../../../hooks/useSiteAccountStatus';
import { SITE_ACCOUNT_LABELS } from '../../../../../../shared/types';
import { bySite } from '../../../../../../shared/siteConnectors';
import type { SiteAccount, SiteAccountStatus } from '../../../../../../shared/types';
import type { BrowserSignInRow } from '../../../../../../shared/siteConnectors';
import { AccountStatusPill, pillStateOf } from '../AccountStatusPill';
import { fillTemplate } from '../../../../../../shared/fillTemplate';

interface Props {
  site: SiteAccount;
  t: (key: string) => string;
}

/** What each site's row says it can read signed in and signed out. */
const STATUS_KEYS: Record<SiteAccount, { signedIn: string; signedOut: string }> = {
  x: { signedIn: 'settings.mcp.x.signedIn', signedOut: 'settings.mcp.x.signedOut' },
  ...bySite(({ keys }) => ({ signedIn: keys.signedIn, signedOut: keys.signedOut })),
};

/** A site signed in to in the user's own browser (Netflix) names its profile and what is left to do; the others have none. */
const PROFILE_KEYS: Record<SiteAccount, BrowserSignInRow['profileKeys'] | null> = {
  x: null,
  ...bySite((row) => ('profileKeys' in row ? row.profileKeys : null)),
};

/** The hint beside the pill: the profile Yobi reads with when the site has one, else what the sign-in gives. */
function statusText(status: SiteAccountStatus | null, site: SiteAccount, t: (key: string) => string): string {
  const profileKeys = PROFILE_KEYS[site];
  if (status?.loggedIn && status.profileName && profileKeys) return fillTemplate(t(profileKeys.signedInAs), { name: status.profileName });
  return t(status?.loggedIn ? STATUS_KEYS[site].signedIn : STATUS_KEYS[site].signedOut);
}

/**
 * The site sign-in on its connector card. Flows read with it too, so it shows whether the
 * connector is on or off. Netflix is signed in to in the user's own browser: the row names the
 * profile Yobi reads with, offers to pick another, and says what the open sign-in window wants.
 */
export const SiteSignInRow: React.FC<Props> = ({ site, t }) => {
  const status = useSiteAccount(site);
  const loggedIn = status?.loggedIn ?? null;
  const [busy, setBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const label = SITE_ACCOUNT_LABELS[site];
  const profileKeys = PROFILE_KEYS[site];

  // Every outcome of the sign-in window, including closing it without signing in, ends in a status event.
  useEffect(() => siteAccountApi.onStatusChanged(() => setBusy(false)), []);

  const login = async (): Promise<void> => {
    setBusy(true);
    const opened = await siteAccountApi.openLogin(site);
    if (!opened) setBusy(false);
  };

  const logout = async (): Promise<void> => {
    setBusy(true);
    try {
      await siteAccountApi.logout(site);
    } finally {
      setBusy(false);
    }
  };

  const switchProfile = async (): Promise<void> => {
    setBusy(true);
    try {
      await netflixBrowserApi.switchProfile();
    } finally {
      setBusy(false);
    }
  };

  const issue = status?.issue;
  return (
    <Stack gap={6}>
      <Group justify="space-between" align="center" wrap="nowrap" gap={10}>
        <Group gap={8} align="center" wrap="nowrap" miw={0} flex={1}>
          <AccountStatusPill state={pillStateOf(loggedIn)} t={t} />
          <Text fz="var(--font-size-sm)" c="dimmed" lh={1.5} miw={0}>
            {statusText(status, site, t)}
          </Text>
        </Group>
        {/* The buttons keep their whole label; only the hint beside the pill wraps. */}
        {loggedIn === false && (
          <AppButton variant="default" size="compact-xs" leftSection={<LogIn size={12} />} loading={busy} onClick={() => { void login(); }} style={{ flexShrink: 0 }}>
            {t('settings.accounts.login')}
          </AppButton>
        )}
        {loggedIn === true && (
          <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
            {profileKeys && (
              <AppButton variant="default" size="compact-xs" leftSection={<UserRoundPen size={12} />} loading={busy} onClick={() => { void switchProfile(); }}>
                {t(profileKeys.switchProfile)}
              </AppButton>
            )}
            <AppButton variant="default" size="compact-xs" leftSection={<LogOut size={12} />} disabled={busy} onClick={() => setConfirmLogout(true)}>
              {t('settings.accounts.logout')}
            </AppButton>
          </Group>
        )}
      </Group>
      {issue && profileKeys && (
        <StatusLine tone="warning">
          {fillTemplate(t(profileKeys.issues[issue]), { name: status?.profileName ?? '' })}
        </StatusLine>
      )}

      <WebDialog
        open={confirmLogout}
        title={fillTemplate(t('settings.accounts.logout.confirm.title'), { provider: label })}
        description={fillTemplate(t('settings.accounts.logout.confirm.detail'), { provider: label })}
        confirmText={t('settings.accounts.logout')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          setConfirmLogout(false);
          void logout();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </Stack>
  );
};
