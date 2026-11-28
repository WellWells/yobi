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

/**
 * Receives every confirmation main asks for and shows, as a modal, the ones the chat cannot: the
 * chat puts a request inside its run's turn (`AgentConfirmInline`) and marks a conversation that is
 * not open in the sidebar; this covers another view, rows out of sight, and requests no turn on
 * screen belongs to.
 */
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

  // Main settles a confirmation on its own when it times out or the run is cancelled. It has to
  // come down with it, or the next request slides into the same box under the cursor and the click
  // meant for a stale `git status` lands on a live `rmdir /s /q`.
  useEffect(() => ipcEvents.onAgentConfirmDismiss((id) => useAgentConfirmStore.getState().dismiss(id)), []);

  const current = modalRequest(queue, { chatShown, rowsShown: !folded && !narrow, pendingTurns, inline });
  if (!current) return null;

  const { titleKey, icon } = confirmHeading(current);
  return (
    <AppModal
      // Remounts when the request changes, so a swapped-in request cannot inherit a click that
      // was already travelling toward the previous one.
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
