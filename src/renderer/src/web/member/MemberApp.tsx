import React, { useCallback, useMemo } from 'react';
import { Box, Center, Flex, Loader, MantineProvider, Stack } from '@mantine/core';
import '@mantine/notifications/styles.css';
import { useShallow } from 'zustand/react/shallow';
import { buildMarkdownLabels } from '../../../../shared/markdownLabels';
import { settingsApi } from '../../api/electronApi';
import { AppBackdrop } from '../../components/AppBackdrop';
import { LiveAnnouncer } from '../../components/LiveAnnouncer';
import { NoticeRegion } from '../../components/NoticeRegion';
import { SidebarDrawer, SidebarDrawerBack } from '../../components/SidebarDrawer';
import { ChatHeaderRow, ChatPageContext } from '../../components/chat/ChatHeaderRow';
import { WelcomeScreen } from '../../components/chat/WelcomeScreen';
import { useNarrowWindow } from '../../hooks/useNarrowWindow';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import '../../store/readingStore';
import { initThemeFromConfig } from '../../store/themeStore';
import { connectSystemTextScale } from '../../styles/systemTextScale';
import { APP_MANTINE_THEME, rootColorSchemeManager } from '../../theme';
import { markHostPlatform } from '../../utils/hostPlatform';
import { MarkdownLabelsContext } from '../../utils/markdownConfig';
import { ConversationView } from '../../views/chat/ConversationView';
import { deviceSideBySide, deviceZoom, keepDeviceSideBySide } from '../deviceLook';
import { MemberComposer } from './MemberComposer';
import { MemberSettings } from './MemberSettings';
import { MemberSidebar } from './MemberSidebar';
import { followMember, openConversation, refresh, useMemberStore } from './memberStore';

markHostPlatform();

export async function openMemberPage(): Promise<void> {
  connectSystemTextScale(window.electronAPI);
  followMember();
  useAppStore.setState({ markdownZoom: deviceZoom(), layoutMode: deviceSideBySide() ? 'side-by-side' : 'stacked' });
  useAppStore.subscribe(({ layoutMode }, before) => {
    if (layoutMode !== before.layoutMode) keepDeviceSideBySide(layoutMode === 'side-by-side');
  });
  initThemeFromConfig();
  await Promise.all([
    useI18nStore.getState().loadLocales(),
    refresh(),
    settingsApi.getPromptPreferences().then(({ nickname }) => useAppStore.getState().setUserNickname(nickname ?? '')).catch(() => undefined),
  ]);
}

function Page(): React.ReactElement | null {
  const { home, open, doc } = useMemberStore(useShallow((s) => ({ home: s.home, open: s.open, doc: s.doc })));
  const narrow = useNarrowWindow();
  const blank = open === null;
  const centered = blank && !narrow;
  const startNew = useCallback(() => { void openConversation(null); }, []);
  const page = useMemo(
    () => ({ onNewConversation: startNew, blank, guest: true }),
    [startNew, blank],
  );
  if (!home) return null;

  const content = (): React.ReactNode => {
    if (!open) return <WelcomeScreen />;
    if (!doc) return <Center h="100%"><Loader /></Center>;
    return <ConversationView key={open} conversation={doc} conversationPath={open} readOnly />;
  };

  return (
    <ChatPageContext.Provider value={page}>
      <SidebarDrawerBack />
      <SidebarDrawer selection={open}><MemberSidebar home={home} /></SidebarDrawer>
      <Stack component="main" data-region="main" gap={0} flex={1} miw={0} h="100%" bg="var(--page-bg)" style={{ overflow: 'hidden' }}>
        <ChatHeaderRow>{null}</ChatHeaderRow>
        <Box flex={centered ? 1 : 0} />
        <Box
          flex={centered ? '0 0 auto' : 1}
          style={{
            overflowY: blank ? 'visible' : 'auto',
            ...(blank && narrow ? { display: 'flex', flexDirection: 'column', justifyContent: 'center' } : {}),
          }}
        >
          {content()}
        </Box>
        <MemberComposer centered={centered} bare={blank} answering={home.run !== null} />
        <Box flex={centered ? 1.25 : 0} />
      </Stack>
    </ChatPageContext.Provider>
  );
}

export function MemberApp({ children }: { children?: React.ReactNode }): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const labels = useMemo(() => buildMarkdownLabels(t), [t]);
  return (
    <MantineProvider theme={APP_MANTINE_THEME} colorSchemeManager={rootColorSchemeManager}>
      <NoticeRegion />
      <LiveAnnouncer />
      <MarkdownLabelsContext.Provider value={labels}>
        <Flex
          h="var(--app-height, 100dvh)"
          top="var(--app-page-top, 0)"
          p="0 var(--safe-right) 0 var(--safe-left)"
          bg="var(--mantine-color-body)"
          pos="relative"
          style={{ overflow: 'hidden', isolation: 'isolate' }}
        >
          <AppBackdrop />
          <Page />
          <MemberSettings />
        </Flex>
      </MarkdownLabelsContext.Provider>
      {children}
    </MantineProvider>
  );
}
