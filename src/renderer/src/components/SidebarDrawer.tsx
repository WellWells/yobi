import React, { useEffect } from 'react';
import { Box, Overlay } from '@mantine/core';
import { PanelLeftOpen } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Z_SIDEBAR_DRAWER } from '../config/zLayers';
import { useNarrowWindow } from '../hooks/useNarrowWindow';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { useSidebarDrawerStore } from '../store/sidebarDrawerStore';
import { isComposingKey } from '../utils/imeKeys';
import { BACKDROP_OPACITY } from '../theme/mantineTheme';
import { ToolbarIconButton } from './PanelToolbar';
import styles from './SidebarDrawer.module.css';

function dialogOnScreen(): boolean {
  return Array.from(document.querySelectorAll('[aria-modal="true"]')).some((dialog) => dialog.checkVisibility());
}

interface SidebarDrawerProps {
  selection: string | null;
  children: React.ReactNode;
}

export const SidebarDrawer: React.FC<SidebarDrawerProps> = ({ selection, children }) => {
  const narrow = useNarrowWindow();
  const { open, close } = useSidebarDrawerStore(useShallow((s) => ({ open: s.open, close: s.close })));
  const listView = useAppStore((s) => s.currentView === 'chat' || s.currentView === 'flow');
  const out = narrow && open;

  useEffect(() => {
    if (!narrow || !listView) close();
  }, [narrow, listView, close]);
  useEffect(() => {
    close();
  }, [selection, close]);
  useEffect(() => {
    if (!out) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposingKey(event) || event.defaultPrevented || dialogOnScreen()) return;
      close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [out, close]);

  return (
    <>
      <Box
        data-sidebar-drawer={narrow ? (open ? 'open' : 'closed') : undefined}
        className={out ? styles.drawer : undefined}
        style={narrow
          ? { display: open ? 'flex' : 'none', position: 'absolute', top: 0, bottom: 0, left: 0, zIndex: Z_SIDEBAR_DRAWER }
          : { display: 'contents' }}
      >
        {children}
      </Box>
      {out && (
        <Overlay
          backgroundOpacity={BACKDROP_OPACITY}
          zIndex={Z_SIDEBAR_DRAWER - 1}
          onClick={close}
          data-sidebar-drawer-backdrop=""
        />
      )}
    </>
  );
};

interface SidebarDrawerButtonProps {
  label?: string;
}

export const SidebarDrawerButton: React.FC<SidebarDrawerButtonProps> = ({ label }) => {
  const narrow = useNarrowWindow();
  const t = useI18nStore((s) => s.t);
  const setOpen = useSidebarDrawerStore((s) => s.setOpen);
  if (!narrow) return null;
  return <ToolbarIconButton icon={PanelLeftOpen} label={label ?? t('sidebar.expand')} onClick={() => setOpen(true)} />;
};
