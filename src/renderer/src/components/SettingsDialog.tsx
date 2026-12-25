import React, { useEffect, useState } from 'react';
import { rem } from '@mantine/core';
import { Z_SETTINGS } from '../config/zLayers';
import { useI18nStore } from '../store/i18nStore';
import { isComposingKey } from '../utils/imeKeys';
import { useBackCloses } from '../hooks/useBackCloses';
import { useHandheld } from '../hooks/useHandheld';
import { backInSettings, useSettingsPlaceStore } from '../store/settingsPlaceStore';
import { AppModal } from './AppModal';
import { SheetHeader } from './SheetHeader';
import { SHEET_IN_MS } from './sheetPlace';
import { TOP_ROW_HEIGHT } from './PanelToolbar';

export const SETTINGS_DIALOG_MAX_WIDTH = 1_120;
export const SETTINGS_DIALOG_MAX_HEIGHT = 920;
const MAX_HEIGHT = rem(SETTINGS_DIALOG_MAX_HEIGHT);
export const SETTINGS_DIALOG_MARGIN = 24;
const SIDE_MARGIN = `clamp(${SETTINGS_DIALOG_MARGIN / 2}px, 2.5vw, ${SETTINGS_DIALOG_MARGIN}px)`;

const TOP = `max(${rem(TOP_ROW_HEIGHT)}, (100dvh - ${MAX_HEIGHT}) / 2)`;
const BOTTOM = `${SETTINGS_DIALOG_MARGIN}px`;

const AT_REST_MS = SHEET_IN_MS;

export const SETTINGS_DIALOG_ID = 'yobi-settings-dialog';

const DROPDOWNS = '.mantine-Popover-dropdown, .mantine-Menu-dropdown, .mantine-Combobox-dropdown, [data-menu-dropdown]';

export function escapeBelongsElsewhere(event: KeyboardEvent, ownRoot: Element | null): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (target && target !== document.body && !ownRoot?.contains(target)) return true;
  if (target?.getAttribute('data-mantine-stop-propagation') === 'true') return true;
  if (target?.closest(DROPDOWNS)) return true;
  return Array.from(document.querySelectorAll('[aria-modal="true"]'))
    .some((dialog) => !ownRoot?.contains(dialog) && dialog.checkVisibility());
}

export function useEscapeToClose(opened: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!opened) return undefined;
    const elsewhere = new WeakSet<KeyboardEvent>();
    const onCapture = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && escapeBelongsElsewhere(event, document.getElementById(SETTINGS_DIALOG_ID))) elsewhere.add(event);
    };
    const onBubble = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposingKey(event) || event.defaultPrevented || elsewhere.has(event)) return;
      onClose();
    };
    window.addEventListener('keydown', onCapture, true);
    window.addEventListener('keydown', onBubble);
    return () => {
      window.removeEventListener('keydown', onCapture, true);
      window.removeEventListener('keydown', onBubble);
    };
  }, [opened, onClose]);
}

const BackStep: React.FC<{ opened: boolean }> = ({ opened }) => {
  useBackCloses(opened, backInSettings, { ownSwipe: true });
  return null;
};

const SettingsSheetHeader: React.FC<Pick<SettingsDialogProps, 'opened' | 'onClose'> & { ref: React.RefObject<HTMLDivElement | null> }> = ({ opened, onClose, ref }) => {
  const t = useI18nStore((s) => s.t);
  const page = useSettingsPlaceStore((s) => s.page);
  const trail = useSettingsPlaceStore((s) => s.trail);
  useBackCloses(opened && page !== null, backInSettings, { ownSwipe: true });
  return (
    <>
      <SheetHeader
        ref={ref}
        tall
        ownSwipe
        title={page ?? t('nav.settings')}
        onClose={onClose}
        closeLabel={t('settings.dialog.close')}
        {...(page === null ? {} : { onBack: backInSettings })}
      />
      {trail.map((from, step) => <BackStep key={`${step}-${from}`} opened={opened} />)}
    </>
  );
};

interface SettingsDialogProps {
  opened: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({ opened, onClose, children }) => {
  const t = useI18nStore((s) => s.t);
  const handheld = useHandheld();
  useEscapeToClose(opened, onClose);
  const [atRest, setAtRest] = useState(false);
  useEffect(() => {
    if (!opened) return undefined;
    const timer = setTimeout(() => setAtRest(true), AT_REST_MS);
    return () => {
      clearTimeout(timer);
      setAtRest(false);
    };
  }, [opened]);
  return (
    <AppModal
      id={SETTINGS_DIALOG_ID}
      opened={opened}
      onClose={onClose}
      title={t('nav.settings')}
      closeOnEscape={false}
      closeButtonProps={{ 'aria-label': t('settings.dialog.close') }}
      keepMounted
      keepMountedMode="display-none"
      lockScroll={false}
      centered={false}
      zIndex={Z_SETTINGS}
      attributes={{ content: { 'data-grouped': '', 'data-at-rest': atRest || undefined } }}
      onExitTransitionEnd={() => {
        const place = useSettingsPlaceStore.getState();
        if (handheld || place.page !== null) place.close();
      }}
      sheetHeader={(header) => <SettingsSheetHeader ref={header} opened={opened} onClose={onClose} />}
      styles={{
        inner: {
          paddingTop: TOP,
          paddingBottom: BOTTOM,
          paddingInline: SIDE_MARGIN,
        },
        content: {
          flex: `0 0 min(${SETTINGS_DIALOG_MAX_WIDTH}px, 100%)`,
          height: `min(${MAX_HEIGHT}, var(--app-height, 100dvh) - ${rem(TOP_ROW_HEIGHT)} - ${BOTTOM})`,
          maxHeight: 'none',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          background: 'var(--mantine-color-body)',
        },
        header: { background: 'var(--mantine-color-body)', minHeight: 0, paddingBlock: 10 },
        body: { flex: 1, minHeight: 0, padding: 0, display: 'flex' },
      }}
    >
      {children}
    </AppModal>
  );
};
