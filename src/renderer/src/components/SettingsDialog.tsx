import React, { useEffect } from 'react';
import { rem } from '@mantine/core';
import { Z_SETTINGS } from '../config/zLayers';
import { useI18nStore } from '../store/i18nStore';
import { isComposingKey } from '../utils/imeKeys';
import { AppModal } from './AppModal';
import { TOP_ROW_HEIGHT } from './PanelToolbar';

export const SETTINGS_DIALOG_MAX_WIDTH = 1_120;
export const SETTINGS_DIALOG_MAX_HEIGHT = 880;
const MAX_HEIGHT = rem(SETTINGS_DIALOG_MAX_HEIGHT);
export const SETTINGS_DIALOG_MARGIN = 24;
const SIDE_MARGIN = `clamp(${SETTINGS_DIALOG_MARGIN / 2}px, 2.5vw, ${SETTINGS_DIALOG_MARGIN}px)`;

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

interface SettingsDialogProps {
  opened: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({ opened, onClose, children }) => {
  const t = useI18nStore((s) => s.t);
  useEscapeToClose(opened, onClose);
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
      styles={{
        inner: {
          paddingTop: `max(${rem(TOP_ROW_HEIGHT)}, (100dvh - ${MAX_HEIGHT}) / 2)`,
          paddingBottom: SETTINGS_DIALOG_MARGIN,
          paddingInline: SIDE_MARGIN,
        },
        content: {
          flex: `0 0 min(${SETTINGS_DIALOG_MAX_WIDTH}px, 100%)`,
          height: `min(${MAX_HEIGHT}, 100dvh - ${rem(TOP_ROW_HEIGHT)} - ${SETTINGS_DIALOG_MARGIN}px)`,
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
