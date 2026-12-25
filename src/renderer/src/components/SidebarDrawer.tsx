import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Overlay } from '@mantine/core';
import { PanelLeftOpen, createLucideIcon } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Z_SIDEBAR_DRAWER } from '../config/zLayers';
import { useBackCloses } from '../hooks/useBackCloses';
import { useDrawerSwipe } from '../hooks/useDrawerSwipe';
import { useHandheld } from '../hooks/useHandheld';
import { useNarrowWindow } from '../hooks/useNarrowWindow';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { useSidebarDrawerStore } from '../store/sidebarDrawerStore';
import { isComposingKey } from '../utils/imeKeys';
import { BACKDROP_OPACITY } from '../theme/mantineTheme';
import { ROUND_BUTTON, ToolbarButtonLookProvider, ToolbarIconButton } from './PanelToolbar';
import styles from './SidebarDrawer.module.css';

const SLID_IN_MS = 450;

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
  const handheld = useHandheld();
  const out = narrow && open;
  const [settled, setSettled] = useState(out);
  useEffect(() => {
    if (!out) return undefined;
    const timer = setTimeout(() => setSettled(true), frame.current?.checkVisibility() === false ? 0 : SLID_IN_MS);
    return () => {
      clearTimeout(timer);
      setSettled(false);
    };
  }, [out]);
  const drawer = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => { frame.current = drawer.current?.parentElement ?? null; }, []);
  useDrawerSwipe(frame, drawer, {
    enabled: narrow,
    opened: open,
    onOpen: () => useSidebarDrawerStore.getState().setOpen(true),
    onClose: close,
  });

  useEffect(() => {
    if (!narrow || (!listView && !handheld)) close();
  }, [narrow, listView, handheld, close]);
  const picked = useRef(selection);
  useEffect(() => {
    if (picked.current === selection) return;
    picked.current = selection;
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
        ref={drawer}
        data-sidebar-drawer={narrow ? (open ? 'open' : 'closed') : undefined}
        data-settled={settled || undefined}
        data-pushes={handheld || undefined}
        className={narrow ? styles.drawer : undefined}
        style={narrow
          ? { display: open ? 'flex' : 'none', position: 'absolute', top: 0, bottom: 0, left: 0, zIndex: handheld ? 0 : Z_SIDEBAR_DRAWER }
          : { display: 'contents' }}
      >
        {children}
      </Box>
      {}
      {(out || (narrow && handheld)) && (
        <Overlay
          backgroundOpacity={BACKDROP_OPACITY}
          zIndex={Z_SIDEBAR_DRAWER - 1}
          className={styles.backdrop}
          onClick={close}
          data-sidebar-drawer-backdrop={out ? '' : undefined}
        />
      )}
    </>
  );
};

export const SidebarDrawerBack: React.FC = () => {
  const narrow = useNarrowWindow();
  const { open, close } = useSidebarDrawerStore(useShallow((s) => ({ open: s.open, close: s.close })));
  const listView = useAppStore((s) => s.currentView === 'chat' || s.currentView === 'flow');
  const handheld = useHandheld();
  useBackCloses(narrow && open && (listView || handheld), close, { ownSwipe: true });
  return null;
};

const MenuIcon = createLucideIcon('menu-short', [['path', { d: 'M4 9h16', key: 'long' }], ['path', { d: 'M4 15.5h10', key: 'short' }]]);

interface SidebarDrawerButtonProps {
  label?: string;
}

export const SidebarDrawerButton: React.FC<SidebarDrawerButtonProps> = ({ label }) => {
  const narrow = useNarrowWindow();
  const t = useI18nStore((s) => s.t);
  const setOpen = useSidebarDrawerStore((s) => s.setOpen);
  const handheld = useHandheld();
  if (!narrow) return null;
  const button = <ToolbarIconButton icon={handheld ? MenuIcon : PanelLeftOpen} label={label ?? t('sidebar.expand')} onClick={() => setOpen(true)} />;
  return handheld ? <ToolbarButtonLookProvider look={ROUND_BUTTON}>{button}</ToolbarButtonLookProvider> : button;
};
