import React, { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ipcEvents } from '../api/electronApi';
import { useI18nStore } from '../store/i18nStore';
import { useAppStore } from '../store/appStore';
import { useSidebarLayoutStore } from '../store/sidebarLayoutStore';
import { modalRequest, useAgentConfirmStore } from '../store/agentConfirmStore';
import { useNarrowWindow } from '../hooks/useNarrowWindow';
import { AppModal } from './AppModal';
import { AgentConfirmContent, confirmHeading } from './AgentConfirmContent';
import { Z_MODAL_CONFIRM } from '../config/zLayers';

export const AgentConfirmDialog: React.FC = () => {
  const t = useI18nStore((s) => s.t);
  const { queue, inline, respond } = useAgentConfirmStore(
    useShallow((s) => ({ queue: s.queue, inline: s.inline, respond: s.respond })),
  );
  const { chatShown, pendingTurns } = useAppStore(
    useShallow((s) => ({ chatShown: s.currentView === 'chat', pendingTurns: s.pendingTurns })),
  );
  const folded = useSidebarLayoutStore((s) => s.collapsed);
  const narrow = useNarrowWindow();

  useEffect(() => ipcEvents.onAgentConfirm((payload) => useAgentConfirmStore.getState().add(payload)), []);

  useEffect(() => ipcEvents.onAgentConfirmDismiss((id) => useAgentConfirmStore.getState().dismiss(id)), []);

  const current = modalRequest(queue, { chatShown, rowsShown: !folded && !narrow, pendingTurns, inline });
  if (!current) return null;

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
