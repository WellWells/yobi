import React, { useEffect } from 'react';
import { VisuallyHidden } from '@mantine/core';
import { ipcEvents } from '../api/electronApi';
import { announce, useAnnouncerStore } from '../store/announcerStore';
import { useI18nStore } from '../store/i18nStore';
import { fillTemplate } from '../../../shared/fillTemplate';
import type { ChatTurnEvent, FlowExecutionEvent } from '../../../shared/types';

type Translate = (key: string) => string;

const NO_BREAK_SPACE = String.fromCharCode(0xa0);

export function chatTurnAnnouncement(event: ChatTurnEvent, t: Translate): string | null {
  if (event.phase !== 'done' || event.stopped) return null;
  return t('a11y.d.announce.replyDone');
}

const BUILTIN_FLOW_PREFIX = 'builtin-';

export function flowEndAnnouncement(event: FlowExecutionEvent, t: Translate): string | null {
  if (!event.outcome || event.flowId.startsWith(BUILTIN_FLOW_PREFIX)) return null;
  const template = event.outcome === 'succeeded'
    ? t('a11y.d.announce.flowSucceeded')
    : event.outcome === 'stopped' ? t('a11y.d.announce.flowStopped') : t('a11y.d.announce.flowFailed');
  return fillTemplate(template, { name: event.name });
}

export function LiveRegion(): React.ReactElement {
  const message = useAnnouncerStore((s) => s.message);
  const seq = useAnnouncerStore((s) => s.seq);
  return (
    <VisuallyHidden role="status" aria-live="polite" aria-atomic="true" data-live-announcer="">
      {}
      {message}{seq % 2 === 1 ? NO_BREAK_SPACE : ''}
    </VisuallyHidden>
  );
}

export function LiveAnnouncer(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const isReady = useI18nStore((s) => s.isReady);

  useEffect(() => {
    if (!isReady) return;
    const say = (text: string | null): void => { if (text) announce(text); };
    const unsubs = [
      ipcEvents.onChatTurn((event) => say(chatTurnAnnouncement(event, t))),
      ipcEvents.onFlowExecutionEnded((event) => say(flowEndAnnouncement(event, t))),
    ];
    return () => unsubs.forEach((off) => off());
  }, [isReady, t]);

  return <LiveRegion />;
}
