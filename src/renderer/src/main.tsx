import React from 'react';
import ReactDOM from 'react-dom/client';
import { Box, MantineProvider, Portal } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import { App } from './App';
import { LiveAnnouncer } from './components/LiveAnnouncer';
import { useI18nStore } from './store/i18nStore';
import { useThemeStore } from './store/themeStore';
import { APP_MANTINE_THEME, rootColorSchemeManager } from './theme';
import './store/readingStore';
import './styles/globals.css';
import { markHostPlatform } from './utils/hostPlatform';
import { startConversationMoveSync } from './store/conversationMoves';
import { connectSystemTextScale } from './styles/systemTextScale';

startConversationMoveSync();
markHostPlatform();
const disconnectTextScale = connectSystemTextScale(window.electronAPI);
window.addEventListener('pagehide', disconnectTextScale, { once: true });
if (import.meta.hot) import.meta.hot.dispose(disconnectTextScale);

const PERF_FLUSH_INTERVAL_MS = 30_000;
const perfFlushTimer = window.setInterval(() => {
  performance.clearMarks();
  performance.clearMeasures();
  performance.clearResourceTimings();
}, PERF_FLUSH_INTERVAL_MS);
window.addEventListener('pagehide', () => window.clearInterval(perfFlushTimer));

useThemeStore.getState();

function NoticeRegion() {
  const t = useI18nStore((s) => s.t);
  return (
    <Portal>
      <Box role="region" aria-label={t('notify.region')}>
        <Notifications position="top-right" withinPortal={false} />
      </Box>
    </Portal>
  );
}

function Root() {
  return (
    <MantineProvider theme={APP_MANTINE_THEME} colorSchemeManager={rootColorSchemeManager}>
      <NoticeRegion />
      {}
      <LiveAnnouncer />
      <App />
    </MantineProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
