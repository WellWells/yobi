import React, { useLayoutEffect, useRef } from 'react';
import { Box, Text } from '@mantine/core';
import { ChevronLeft, X } from 'lucide-react';
import { useBackSwipe, useSheetPull } from '../hooks/useSheetSwipe';
import { useI18nStore } from '../store/i18nStore';
import { ROUND_BUTTON, ToolbarButtonLookProvider, ToolbarIconButton } from './PanelToolbar';
import styles from './SheetHeader.module.css';

interface SheetHeaderProps {
  title: React.ReactNode;
  onClose: () => void;
  closeLabel?: string;
  onBack?: () => void;
  deeper?: boolean;
  tall?: boolean;
  locked?: boolean;
  held?: boolean;
  ownSwipe?: boolean;
  unfocused?: boolean;
  ref?: React.RefObject<HTMLDivElement | null>;
}

export const SheetHeader: React.FC<SheetHeaderProps> = ({ title, onClose, closeLabel, onBack, deeper = false, tall = false, locked = false, held = false, ownSwipe = false, unfocused = false, ref }) => {
  const t = useI18nStore((s) => s.t);
  const own = useRef<HTMLDivElement>(null);
  const header = ref ?? own;
  const pull = useSheetPull(header, onClose);
  const goesBack = deeper || onBack !== undefined;
  useBackSwipe(header, !goesBack || locked || held || ownSwipe ? null : onBack ? 'page' : 'sheet', onBack ?? onClose);
  const place = onBack ? title : null;
  const before = useRef(place);
  useLayoutEffect(() => {
    if (before.current === place) return;
    before.current = place;
    header.current?.focus({ preventScroll: true });
  }, [place, header]);
  const named = useRef(title);
  const renamed = useRef(false);
  if (named.current !== title) {
    renamed.current ||= typeof title === 'string';
    named.current = title;
  }
  return (
    <Box
      ref={header}
      className={styles.header}
      tabIndex={-1}
      data-autofocus={unfocused ? undefined : ''}
      data-grabber={(!tall && !goesBack && !locked && !held) || undefined}
      {...(goesBack || locked || held ? {} : pull)}
    >
      {!locked && (
        <Box className={styles.start}>
          <ToolbarButtonLookProvider look={ROUND_BUTTON}>
            <ToolbarIconButton
              icon={goesBack ? ChevronLeft : X}
              label={goesBack ? t('sheet.back') : closeLabel ?? t('sheet.close')}
              onClick={onBack ?? onClose}
            />
          </ToolbarButtonLookProvider>
        </Box>
      )}
      <Text key={typeof title === 'string' ? title : undefined} component="div" className={styles.name} data-renamed={renamed.current || undefined} fz="var(--reading-size)" fw={600} truncate>{title}</Text>
    </Box>
  );
};
