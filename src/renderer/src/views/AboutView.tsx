import React, { useEffect, useState } from 'react';
import { Box, Button, Container, Divider, Flex, Group, Stack, Text } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import { useI18nStore } from '../store/i18nStore';
import { updateStatus, useUpdateStore } from '../store/useUpdateStore';
import { Bug, Download, Info, Newspaper, RefreshCw, Scale, Store } from 'lucide-react';
import { GithubIcon } from '../config/brandIcons';
import { AtComputer } from '../components/AtComputer';
import { SectionCard } from '../components/SectionCard';
import { GroupHeader } from '../components/GroupHeader';
import { GITHUB_ISSUES_URL, GITHUB_REPO_URL, howItWorksUrl } from '../config/projectLinks';
import { ListCard, ListRow } from '../components/ListCard';
import { SectionTitle } from '../components/SectionTitle';
import { useHandheld } from '../hooks/useHandheld';
import styles from './AboutView.module.css';
import { fillTemplate } from '../../../shared/fillTemplate';

const MICROSOFT_STORE_URL = 'https://apps.microsoft.com/detail/9nnx8prfstc9';

export const AboutView = React.memo(() => {
  const { t, locale } = useI18nStore(useShallow((s) => ({ t: s.t, locale: s.locale })));
  const [appVersion, setAppVersion] = useState('');
  const [appIconDataUrl, setAppIconDataUrl] = useState('');

  const status = useUpdateStore(updateStatus);
  const isStoreBuild = useUpdateStore((s) => s.isStoreBuild);
  const newVersion = useUpdateStore((s) => s.newVersion);
  const releaseUrl = useUpdateStore((s) => s.releaseUrl);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const installUpdate = useUpdateStore((s) => s.installUpdate);
  const openReleaseUrl = useUpdateStore((s) => s.openReleaseUrl);

  useEffect(() => {
    window.electronAPI.getAppVersion().then(setAppVersion);
    window.electronAPI.getAppIconDataUrl().then(setAppIconDataUrl).catch(() => { });
  }, []);

  const isChinese = locale.toLowerCase().includes('zh');
  const blogUrl = isChinese ? 'https://wellstsai.com/' : 'https://wellstsai.com/en/';

  const handheld = useHandheld();
  const links = [
    { label: t('about.blog'), icon: Newspaper, url: blogUrl },
    { label: t('about.github'), icon: GithubIcon, url: GITHUB_REPO_URL },
    { label: t('about.reportIssue'), icon: Bug, url: GITHUB_ISSUES_URL },
    { label: t('about.disclosure.title'), icon: Info, url: howItWorksUrl(locale) },
  ];

  const statusTitle = {
    ready: fillTemplate(t('settings.update.ready'), { version: newVersion ?? '' }),
    downloading: fillTemplate(t('settings.update.downloading'), { version: newVersion ?? '' }),
    available: fillTemplate(t('settings.update.available'), { version: newVersion ?? '' }),
    checking: t('settings.update.checking'),
    failed: t('settings.update.checkFailed'),
    latest: t('settings.update.latest'),
    unchecked: t('settings.update.notChecked'),
  }[status];

  const isBusy = status === 'checking' || status === 'downloading';
  const hasNews = status === 'available' || status === 'ready';

  return (
    <Flex flex={1} direction="column" bg="var(--mantine-color-body)" style={{ overflow: 'hidden' }}>
      <Box flex={1} style={{ overflowY: 'auto', scrollbarGutter: 'stable' }}>
        <Container size={680} pt={8} pb={40}>

        <Box className={styles.hero}>
          {appIconDataUrl && (
            <Box className={styles.heroIconWrapper}>
              <Box
                component="img"
                src={appIconDataUrl}
                alt="App icon"
                draggable={false}
                aria-hidden="true"
                className={styles.heroIconImg}
              />
            </Box>
          )}
          <Text component="h1" className={styles.heroTitle}>
            Yobi
          </Text>
          <Text component="span" className={styles.heroVersion}>
            {appVersion ? `v${appVersion}` : '...'}
          </Text>
          {!handheld && (
            <Group gap={8} justify="center" mt="lg">
              {links.map(({ label, icon: Icon, url }) => (
                <Button
                  key={url}
                  onClick={() => void window.electronAPI.openExternalUrl(url)}
                  variant="outline"
                  size="xs"
                  radius="md"
                  leftSection={<Icon size={13} />}
                >
                  {label}
                </Button>
              ))}
            </Group>
          )}
        </Box>

        <Box mb={20}>
          <SectionCard>
            <Text fz="var(--font-size-base)" c="var(--mantine-color-default-color)" lh={handheld ? 1.5 : 1.75}>
              {t('about.desc')}
            </Text>
          </SectionCard>
        </Box>

        {handheld && (
          <Box mb={20}>
            <ListCard>
              {links.map(({ label, icon: Icon, url }) => (
                <ListRow key={url} kind="link" icon={<Icon size={20} />} label={label} onClick={() => void window.electronAPI.openExternalUrl(url)} />
              ))}
            </ListCard>
          </Box>
        )}

        <Box>
          {!handheld && <GroupHeader label={t('about.group.update')} />}

          <SectionCard style={{ marginBottom: 12 }}>
            {handheld && <SectionTitle icon={null} label={t('about.group.update')} />}
            {isStoreBuild ? (
              <Group justify="space-between" align="center" wrap="nowrap">
                <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
                  <Box c="dimmed"><Store size={13} /></Box>
                  <Text fz="var(--font-size-sm)" fw={600}>
                    {t('settings.update.store.status')}
                  </Text>
                </Group>

                <Button
                  size="xs"
                  variant="light"
                  leftSection={<Store size={13} />}
                  onClick={() => void window.electronAPI.openExternalUrl(MICROSOFT_STORE_URL)}
                  style={{ flexShrink: 0 }}
                >
                  {t('settings.update.store.button')}
                </Button>
              </Group>
            ) : (
              <Group justify="space-between" align="center" wrap="nowrap">
                <Stack gap={2} style={{ minWidth: 0 }}>
                  <Group gap="xs" wrap="nowrap">
                    <Box c={status === 'failed' ? 'var(--error-text)' : hasNews ? 'var(--mantine-color-accent)' : 'dimmed'}>
                      <RefreshCw
                        size={13}
                        className={isBusy ? styles.spinning : undefined}
                      />
                    </Box>
                    <Text fz="var(--font-size-sm)" fw={600} c={status === 'failed' ? 'var(--error-text)' : undefined}>
                      {statusTitle}
                    </Text>
                  </Group>
                  {status === 'failed' && (
                    <Text fz="var(--font-size-xs)" c="dimmed">
                      {t('settings.update.hint.failed')}
                    </Text>
                  )}
                </Stack>

                <AtComputer as="word">
                {status === 'ready' ? (
                  <Button
                    size="xs"
                    variant="filled"
                    leftSection={<RefreshCw size={13} />}
                    onClick={() => { void installUpdate(); }}
                    style={{ flexShrink: 0 }}
                  >
                    {t('settings.update.restart')}
                  </Button>
                ) : status === 'available' ? (
                  <Button
                    size="xs"
                    variant="filled"
                    leftSection={<Download size={13} />}
                    onClick={() => { void openReleaseUrl(); }}
                    disabled={!releaseUrl}
                    style={{ flexShrink: 0 }}
                  >
                    {t('settings.update.download')}
                  </Button>
                ) : (
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<RefreshCw size={13} />}
                    onClick={() => { void checkForUpdates(); }}
                    disabled={isBusy}
                    style={{ flexShrink: 0 }}
                  >
                    {t('settings.update.check')}
                  </Button>
                )}
                </AtComputer>
              </Group>
            )}
          </SectionCard>
        </Box>

        <Box>
          {!handheld && <Divider mt={8} mb={16} />}
          <Stack gap={6} align="center">
            {}
            <Text fz="var(--font-size-sm)" c="dimmed" ta="center">
              Copyright © 2026 WellsTsai.{handheld ? <br /> : ' '}Licensed under the MIT License.
            </Text>
            <AtComputer as="nothing">
              <Button
                variant="subtle"
                color="gray"
                size="xs"
                leftSection={<Scale size={13} />}
                onClick={() => void window.electronAPI.openThirdPartyLicenses()}
              >
                {t('about.licenses.viewAll')}
              </Button>
            </AtComputer>
          </Stack>
        </Box>

        </Container>
      </Box>
    </Flex>
  );
});

AboutView.displayName = 'AboutView';
