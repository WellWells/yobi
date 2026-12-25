import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { MantineProvider } from '@mantine/core';
import '@mantine/core/styles.css';
import { createElectronApi } from '../../../preload/api';
import { WEB_LOOK_ID } from '../../../shared/webApp';
import type { WebLook } from '../../../shared/webApp';
import { useI18nStore } from '../store/i18nStore';
import { adoptTheme, useThemeStore } from '../store/themeStore';
import { themeDef } from '../../../shared/themes';
import '../styles/globals.css';
import '../styles/touch.css';
import { APP_MANTINE_THEME, rootColorSchemeManager } from '../theme';
import { applySystemTextScale } from '../styles/systemTextScale';
import { showPresses } from '../utils/pressFeedback';
import { nativePlatform } from '../utils/webClient';
import { ConnectionNotice } from './ConnectionHelp';
import { Opening } from './Opening';
import { SignIn } from './SignIn';
import { deviceTextScale, deviceTheme, noteComputerTheme } from './deviceLook';
import { openMenusByHolding } from './longPress';
import { saveFile } from './webLocal';
import { makeUpForPlainHttp } from './plainHttp';
import { followVisibleViewport } from './visibleViewport';
import { connect, useWebSession, watchForLinks } from './webSession';
import { reconnect, startTransport, watchReplies, webTransport } from './webTransport';

const RETRY_MS = 3_000;

const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

async function openPages(ask: (Question: React.ComponentType) => void): Promise<React.ComponentType> {
  await startTransport();
  const [{ AppRoot }, { showAppNotice }, { openAsAsked }, { DraftQuestion }] = await Promise.all([
    import('../AppRoot'),
    import('../hooks/useUiNotifications'),
    import('./webAddress'),
    import('./DraftQuestion'),
    useI18nStore.getState().loadLocales(),
  ]);
  watchReplies({
    refused: (message) => showAppNotice({ message, level: 'info' }),
    files: (files) => files.forEach(saveFile),
  });
  ask(DraftQuestion);
  await openAsAsked();
  return () => <AppRoot><ConnectionNotice onRetry={reconnect} /></AppRoot>;
}

async function openMember(ask: (Question: React.ComponentType) => void): Promise<React.ComponentType> {
  await startTransport();
  const [{ MemberApp, openMemberPage }, { openMemberAsAsked }, { DraftQuestion }] = await Promise.all([import('./member/MemberApp'), import('./webAddress'), import('./DraftQuestion')]);
  await openMemberPage();
  ask(DraftQuestion);
  await openMemberAsAsked();
  return () => <MemberApp><ConnectionNotice onRetry={reconnect} /></MemberApp>;
}

let opened: Promise<React.ComponentType> | null = null;

function usePage(): { Page: React.ComponentType | null; Question: React.ComponentType | null; failed: boolean } {
  const [page, setPage] = useState<React.ComponentType | null>(null);
  const [question, setQuestion] = useState<React.ComponentType | null>(null);
  const [failed, setFailed] = useState(false);
  const inside = useWebSession((s) => s.phase === 'in');
  const member = useWebSession((s) => s.session?.member === true);
  useEffect(() => {
    if (!inside) return;
    const ask = (Question: React.ComponentType): void => setQuestion(() => Question);
    opened ??= member ? openMember(ask) : openPages(ask);
    opened.then((ready) => setPage(() => ready), (err: unknown) => {
      console.error('[web] the page did not load:', err);
      setFailed(true);
    });
  }, [inside, member]);
  return { Page: page, Question: question, failed };
}

function WebApp({ look }: { look: WebLook }): React.ReactElement {
  const phase = useWebSession((s) => s.phase);
  const { Page, Question, failed } = usePage();
  if (phase === 'in' && Page) return <Page />;
  return (
    <MantineProvider theme={APP_MANTINE_THEME} colorSchemeManager={rootColorSchemeManager}>
      {phase === 'starting' || phase === 'in'
        ? <Opening failed={failed} onRetry={phase === 'in' ? reconnect : connect} />
        : <SignIn hasLogin={look.password} joinable={look.join} onRetry={connect} />}
      {phase === 'in' && Question && <Question />}
    </MantineProvider>
  );
}

function tintStatusBar(): void {
  const { preference, theme } = useThemeStore.getState();
  const color = getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
    ?.setAttribute('content', preference !== 'auto' && !themeDef(theme).light ? 'black-translucent' : 'default');
}

function pageLook(): WebLook {
  return JSON.parse(document.getElementById(WEB_LOOK_ID)?.textContent ?? '') as WebLook;
}

async function start(): Promise<void> {
  const platform = nativePlatform();
  if (platform) document.documentElement.dataset.device = platform;
  makeUpForPlainHttp();
  followVisibleViewport();
  openMenusByHolding();
  showPresses(document);
  watchForLinks();
  const look = pageLook();
  window.electronAPI = createElectronApi(webTransport, () => '', look.showsUntried);

  let been = false;
  useWebSession.subscribe(({ phase }, before) => {
    if (phase !== 'in' || before.phase === 'in') return;
    if (been) location.reload();
    been = true;
  });
  noteComputerTheme(look.theme);
  adoptTheme(deviceTheme(), true);
  tintStatusBar();
  useThemeStore.subscribe(tintStatusBar);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') applySystemTextScale(deviceTextScale());
  });
  useI18nStore.setState({ locale: look.locale, translations: look.strings, t: (key) => look.strings[key] ?? key });
  document.documentElement.lang = look.locale;

  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode><WebApp look={look} /></React.StrictMode>,
  );

  await connect();
  while (useWebSession.getState().phase === 'starting') {
    await pause(RETRY_MS);
    if (!document.hidden) await connect();
  }
}

void start();
