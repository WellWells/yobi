import React, { useEffect, useState } from 'react';
import { Text } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import { ipcEvents } from '../api/electronApi';
import { useI18nStore } from '../store/i18nStore';
import { useAppStore } from '../store/appStore';
import { useSidebarLayoutStore } from '../store/sidebarLayoutStore';
import { modalClosed, modalRequest, useAgentConfirmStore } from '../store/agentConfirmStore';
import { useNarrowWindow } from '../hooks/useNarrowWindow';
import { isWebClient } from '../utils/webClient';
import { AppModal } from './AppModal';
import { ActionFormView, formHeading } from './actionForm/ActionFormView';
import { ClosedSendCard } from './actionForm/ClosedSendCard';
import { AgentConfirmContent, confirmHeading } from './AgentConfirmContent';
import { Z_MODAL_CONFIRM } from '../config/zLayers';

const FORM_MODAL_STYLES = {
  inner: { top: 'var(--app-top, 0)', height: 'var(--app-height, 100dvh)' },
  content: { maxHeight: 'calc(var(--app-height, 100dvh) - 2rem)' },
};

export const AgentConfirmDialog: React.FC = () => {
  const t = useI18nStore((s) => s.t);
  const { queue, closed, inline, respond, leave, putAway } = useAgentConfirmStore(
    useShallow((s) => ({ queue: s.queue, closed: s.closed, inline: s.inline, respond: s.respond, leave: s.leave, putAway: s.putAway })),
  );
  const { chatShown, pendingTurns } = useAppStore(
    useShallow((s) => ({ chatShown: s.currentView === 'chat', pendingTurns: s.pendingTurns })),
  );
  const folded = useSidebarLayoutStore((s) => s.collapsed);
  const narrow = useNarrowWindow();
  const [stayed, setStayed] = useState(0);

  useEffect(() => ipcEvents.onAgentConfirm((payload) => useAgentConfirmStore.getState().add(payload)), []);

  useEffect(() => ipcEvents.onAgentConfirmDismiss((id, answered) => useAgentConfirmStore.getState().dismiss(id, answered)), []);

  const screen = { chatShown, rowsShown: !folded && !narrow, pendingTurns, inline };
  const current = modalRequest(queue, screen);
  if (!current) {
    const ended = modalClosed(queue, closed, screen);
    if (!ended) return null;
    const { title, icon } = formHeading(ended.draft.form, t);
    return (
      <AppModal key={ended.id} opened onClose={() => putAway(ended.id)} closeOnClickOutside={false} closeOnEscape={false} withCloseButton={false} zIndex={Z_MODAL_CONFIRM} size="lg" icon={icon} title={title}>
        <ClosedSendCard closed={ended} />
      </AppModal>
    );
  }

  const form = current.kind === 'mcp' ? current.form : undefined;
  if (form) {
    const { title, icon } = formHeading(form, t);
    return (
      <AppModal
        key={`${current.id}-${stayed}`}
        opened
        onClose={() => { leave(current.id); if (isWebClient()) setStayed((count) => count + 1); }}
        withCloseButton={false}
        zIndex={Z_MODAL_CONFIRM}
        size="lg"
        icon={icon}
        title={<>{title} {current.kind === 'mcp' && <Text component="span" fz="var(--font-size-sm)" fw={400} c="var(--text-muted)">{current.serverName}</Text>}</>}
        styles={FORM_MODAL_STYLES}
      >
        <ActionFormView id={current.id} place="modal" onRespond={(choice) => respond(current.id, choice)} />
      </AppModal>
    );
  }

  const { titleKey, icon } = confirmHeading(current);
  return (
    <AppModal
      key={current.id}
      opened
      onClose={() => respond(current.id, 'deny')}
      zIndex={Z_MODAL_CONFIRM}
      size={current.kind === 'flow' ? 'md' : 'lg'}
      icon={icon}
      title={t(titleKey)}
    >
      <AgentConfirmContent key={current.id} request={current} onRespond={(choice) => respond(current.id, choice)} />
    </AppModal>
  );
};
