import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppWindow, LogOut } from 'lucide-react';
import { Modal, Button, Group, Text, Checkbox, Box, Flex, Loader } from '@mantine/core';
import { TitleBar } from './components/TitleBar';
import { AppBackdrop } from './components/AppBackdrop';
import { AgentConfirmDialog } from './components/AgentConfirmDialog';
import { TextContextMenu } from './components/textContextMenu/TextContextMenu';
import { SidebarDrawerBack } from './components/SidebarDrawer';
import { ViewBoundary } from './components/ViewBoundary';
import { ChatView } from './views/ChatView';
import { onIdle } from './utils/idle';
import { onceNothingIsWritten } from './utils/openEditors';
import { useShallow } from 'zustand/react/shallow';
import { SettingsDialog } from './components/SettingsDialog';
import { Z_MODAL_CONFIRM } from './config/zLayers';
import { drawnView, isMainView, useAppStore } from './store/appStore';
import { useI18nStore } from './store/i18nStore';
import { reloadSettingsFromConfig, useAppBootstrap } from './hooks/useAppBootstrap';
import { useUiNotifications } from './hooks/useUiNotifications';
import { useShortcutDispatcher } from './shortcuts/useShortcutDispatcher';
import { useRegionCycle } from './shortcuts/useRegionCycle';
import { ipcEvents, settingsApi, windowApi } from './api/electronApi';
import { MarkdownLabelsContext } from './utils/markdownConfig';
import { buildMarkdownLabels } from '../../shared/markdownLabels';

const importSettingsView = () => import('./views/SettingsView');
const importFlowView = () => import('./views/FlowView');

const MemoSettingsView = React.memo(React.lazy(() => importSettingsView().then((m) => ({ default: m.SettingsView }))));
const MemoFlowView = React.memo(React.lazy(() => importFlowView().then((m) => ({ default: m.FlowView }))));

const SettingsHost = React.memo(({ settingsEpoch }: { settingsEpoch: number }) => {
  const { settingsOpen, closeSettings } = useAppStore(useShallow((s) => ({
    settingsOpen: !isMainView(s.currentView),
    closeSettings: s.closeSettings,
  })));
  return (
    <SettingsDialog opened={settingsOpen} onClose={closeSettings}>
      <ViewBoundary><MemoSettingsView key={settingsEpoch} /></ViewBoundary>
    </SettingsDialog>
  );
});
SettingsHost.displayName = 'SettingsHost';

export const App: React.FC = () => {
  const wanted = useAppStore(drawnView);
  const [flowReady, setFlowReady] = useState(false);
  const markFlowReady = useCallback(() => setFlowReady(true), []);
  const shown = wanted === 'flow' && !flowReady ? 'chat' : wanted;
  const { isReady, t } = useI18nStore(useShallow((s) => ({ isReady: s.isReady, t: s.t })));
  const [showCloseDialog, setShowCloseDialog] = useState(false);
  const [closeRemember, setCloseRemember] = useState(false);

  useAppBootstrap();
  useRegionCycle();
  useShortcutDispatcher();
  useUiNotifications();

  const handleCloseDialogRespond = useCallback((action: 'quit' | 'hide') => {
    setShowCloseDialog(false);
    windowApi.respondCloseDialog(action, closeRemember);
  }, [closeRemember]);

  useEffect(() => {
    if (!isReady) return;
    return onIdle(() => {
      void importSettingsView();
      void importFlowView();
    });
  }, [isReady]);

  const [settingsEpoch, setSettingsEpoch] = useState(0);
  useEffect(() => settingsApi.onSettingsChanged(() => {
    void reloadSettingsFromConfig();
    onceNothingIsWritten(() => setSettingsEpoch((epoch) => epoch + 1));
  }), []);

  useEffect(() => {
    const unsub = ipcEvents.onShowCloseDialog(() => {
      setCloseRemember(false);
      setShowCloseDialog(true);
    });
    return unsub;
  }, []);

  const markdownLabels = useMemo(() => buildMarkdownLabels(t), [t]);

  if (!isReady) {
    return (
      <Flex direction="column" h="var(--app-height, 100dvh)" top="var(--app-page-top, 0)" pos="relative" bg="var(--mantine-color-body)" align="center" justify="center" style={{ overflow: 'hidden' }}>
        <Loader size="md" color="var(--mantine-color-accent)" />
      </Flex>
    );
  }

  return (
    <MarkdownLabelsContext.Provider value={markdownLabels}>
    <Flex direction="column" h="var(--app-height, 100dvh)" top="var(--app-page-top, 0)" p="0 var(--safe-right) 0 var(--safe-left)" bg="var(--mantine-color-body)" pos="relative" style={{ overflow: 'hidden', isolation: 'isolate' }}>
      {}
      <AppBackdrop />
      <Flex flex={1} style={{ overflow: 'hidden' }}>
        <Box display={shown === 'chat' ? 'flex' : 'none'} flex={1} style={{ overflow: 'hidden' }}>
          <ChatView />
        </Box>
        <Box display={shown === 'flow' ? 'flex' : 'none'} flex={1} style={{ overflow: 'hidden' }}>
          <ViewBoundary onReady={markFlowReady}><MemoFlowView /></ViewBoundary>
        </Box>
      </Flex>

      <SidebarDrawerBack />

      {}
      <SettingsHost settingsEpoch={settingsEpoch} />

      <AgentConfirmDialog />

      {}
      <TextContextMenu />

      {}
      <Modal
        opened={showCloseDialog}
        onClose={() => { }}
        withCloseButton={false}
        centered
        size="sm"
        zIndex={Z_MODAL_CONFIRM}
        styles={{
          content: {
            background: 'var(--mantine-color-default)',
            border: '1px solid var(--mantine-color-default-border)',
            borderRadius: 'var(--radius-lg)',
          },
          body: { background: 'var(--mantine-color-default)' },
        }}
      >
        <Text fw={700} fz="var(--font-size-md)" mb={6}>
          {t('tray.closeDialog.message')}
        </Text>
        <Text fz="var(--font-size-xs)" c="dimmed" mb={18} lh={1.6}>
          {t('tray.closeDialog.detail')}
        </Text>

        <Group gap={8} mb={8} grow>
          <Button
            variant="default"
            size="md"
            onClick={() => handleCloseDialogRespond('hide')}
            autoFocus
            leftSection={<AppWindow size={15} />}
            styles={{
              root: { height: 'auto', padding: '11px 14px' },
              inner: { justifyContent: 'flex-start' },
              label: { textAlign: 'left' },
            }}
          >
            <Box>
              <Box>{t('tray.closeDialog.hide')}</Box>
              <Text fz="var(--font-size-xs)" fw={400} opacity={0.8} mt={2}>
                {t('tray.closeDialog.hideHint')}
              </Text>
            </Box>
          </Button>
        </Group>

        <Group gap={8} mb={16} grow>
          <Button
            variant="default"
            color="red"
            size="md"
            onClick={() => handleCloseDialogRespond('quit')}
            leftSection={<LogOut size={15} />}
            styles={{
              root: { height: 'auto', padding: '11px 14px' },
              inner: { justifyContent: 'flex-start' },
              label: { textAlign: 'left' },
            }}
          >
            <Box>
              <Box>{t('tray.closeDialog.quit')}</Box>
              <Text fz="var(--font-size-xs)" fw={400} opacity={0.8} mt={2}>
                {t('tray.closeDialog.quitHint')}
              </Text>
            </Box>
          </Button>
        </Group>

        <Checkbox
          checked={closeRemember}
          onChange={(e) => setCloseRemember(e.currentTarget.checked)}
          label={t('tray.closeDialog.remember')}
          size="sm"
          styles={{
            label: { color: 'var(--mantine-color-dimmed)', fontSize: 'var(--font-size-xs)' },
          }}
        />
      </Modal>
    </Flex>

    {}
    <TitleBar />
    </MarkdownLabelsContext.Provider>
  );
};

