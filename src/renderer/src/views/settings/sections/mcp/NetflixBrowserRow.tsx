import React, { useCallback, useEffect, useState } from 'react';
import { Group, Image, Stack, Text } from '@mantine/core';
import { AppWindow, Download } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { StatusLine } from '../../../../components/StatusLine';
import { WebDialog } from '../../../../components/WebDialog';
import { FitSelectDropdown } from '../../FitSelectDropdown';
import { clipboardApi, netflixBrowserApi } from '../../../../api/electronApi';
import { useSiteAccountStatus } from '../../../../hooks/useSiteAccountStatus';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { NetflixBrowserList, NetflixBrowserOption } from '../../../../../../shared/types';

interface Props {
  t: (key: string) => string;
}

/** The menu's last item: the file picker for a browser Yobi did not find. */
const PICK_OTHER = '__pick__';
const CHROME_DOWNLOAD_URL = 'https://www.google.com/chrome/';

function BrowserIcon({ option }: { option: NetflixBrowserOption | undefined }): React.ReactElement {
  if (option?.icon) return <Image src={option.icon} w={16} h={16} fit="contain" alt="" />;
  return <AppWindow size={16} aria-hidden />;
}

/**
 * Which of the user's Chromium browsers Netflix is read in. Yobi starts it on a
 * profile folder of its own, so the person's tabs, bookmarks and sign-ins are never touched. The
 * list is looked for again each time the menu opens; another browser means signing in again, so
 * a change while signed in is confirmed first.
 */
export const NetflixBrowserRow: React.FC<Props> = ({ t }) => {
  const loggedIn = useSiteAccountStatus('netflix');
  const [list, setList] = useState<NetflixBrowserList | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [notChromium, setNotChromium] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    setList(await netflixBrowserApi.list());
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const apply = async (value: string): Promise<void> => {
    setBusy(true);
    try {
      await netflixBrowserApi.set(value);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const choose = async (value: string): Promise<void> => {
    setNotChromium(false);
    let next = value;
    if (value === PICK_OTHER) {
      const picked = await netflixBrowserApi.pick();
      if (!picked.ok) {
        setNotChromium(picked.reason === 'notChromium');
        return;
      }
      next = picked.value;
    }
    if (next === list?.selected) return;
    // Another browser cannot use this sign-in: say so before signing out.
    if (loggedIn) setPending(next);
    else await apply(next);
  };

  const browsers = list?.browsers ?? [];
  const current = browsers.find((option) => option.value === list?.selected);
  const options = [
    ...browsers.map((option) => ({ value: option.value, label: option.label })),
    { value: PICK_OTHER, label: t('settings.mcp.netflix.browser.pickOther') },
  ];
  const byValue = new Map(browsers.map((option) => [option.value, option]));

  return (
    <Stack gap={6}>
      <Group justify="space-between" align="center" wrap="nowrap" gap={10}>
        <Text fz="var(--font-size-sm)" c="dimmed" lh={1.5} miw={0}>
          {t('settings.mcp.netflix.browser.hint')}
        </Text>
        <FitSelectDropdown
          aria-label={t('settings.mcp.netflix.browser.label')}
          value={list?.selected || null}
          options={options}
          placeholder={list ? t('settings.mcp.netflix.browser.noneShort') : ''}
          disabled={!list || busy}
          leftSection={current ? <BrowserIcon option={current} /> : undefined}
          renderOption={({ option }) => (
            <Group gap={8} wrap="nowrap">
              {option.value === PICK_OTHER ? <AppWindow size={16} aria-hidden /> : <BrowserIcon option={byValue.get(option.value)} />}
              <Text inherit>{option.label}</Text>
            </Group>
          )}
          onDropdownOpen={() => { void refresh(); }}
          onChange={(value) => { void choose(value); }}
        />
      </Group>
      {list && browsers.length === 0 && (
        <Stack gap={6} align="flex-start">
          <StatusLine tone="warning">{t('settings.mcp.netflix.browser.none')}</StatusLine>
          <AppButton size="compact-xs" variant="subtle" leftSection={<Download size={12} />} onClick={() => { void clipboardApi.openExternalUrl(CHROME_DOWNLOAD_URL); }}>
            {t('settings.mcp.netflix.browser.download')}
          </AppButton>
        </Stack>
      )}
      {current?.drm === 'opt-in' && (
        <StatusLine tone="warning">{fillTemplate(t('settings.mcp.netflix.browser.optIn'), { browser: current.label })}</StatusLine>
      )}
      {current?.drm === 'no' && (
        <StatusLine tone="warning">{fillTemplate(t('settings.mcp.netflix.browser.noDrm'), { browser: current.label })}</StatusLine>
      )}
      {notChromium && <StatusLine tone="error">{t('settings.mcp.netflix.browser.notChromium')}</StatusLine>}

      <WebDialog
        open={pending !== null}
        title={t('settings.mcp.netflix.browser.switch.title')}
        description={fillTemplate(t('settings.mcp.netflix.browser.switch.detail'), { browser: current?.label ?? '' })}
        confirmText={t('settings.mcp.netflix.browser.switch.confirm')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          const next = pending;
          setPending(null);
          if (next !== null) void apply(next);
        }}
        onCancel={() => setPending(null)}
      />
    </Stack>
  );
};
