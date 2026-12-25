import React from 'react';
import { MantineProvider } from '@mantine/core';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import { App } from './App';
import { LiveAnnouncer } from './components/LiveAnnouncer';
import { NoticeRegion } from './components/NoticeRegion';
import { useThemeStore } from './store/themeStore';
import { APP_MANTINE_THEME, rootColorSchemeManager } from './theme';
import './store/readingStore';
import './styles/globals.css';
import './styles/touch.css';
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

export function AppRoot({ children }: { children?: React.ReactNode }) {
  return (
    <MantineProvider theme={APP_MANTINE_THEME} colorSchemeManager={rootColorSchemeManager}>
      <NoticeRegion />
      {}
      <LiveAnnouncer />
      <App />
      {children}
    </MantineProvider>
  );
}
