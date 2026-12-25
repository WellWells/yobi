import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box, Group, Modal, type ModalProps, Text } from '@mantine/core';
import { useBackCloses } from '../hooks/useBackCloses';
import { useHandheld } from '../hooks/useHandheld';
import { SheetHeader } from './SheetHeader';
import { leaveBehind } from './sheetLeaving';
import { InSheet, useDrawnClosed, useSheetPlace } from './sheetPlace';
import { TOOLBAR_BUTTON, ToolbarButtonLookProvider } from './PanelToolbar';

type ModalStyles = ModalProps['styles'];

const CHROME_STYLES: Record<string, React.CSSProperties> = {
  content: {
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border)',
  },
  header: {
    background: 'var(--bg-secondary)',
    borderBottom: '1px solid var(--border)',
  },
  body: {
    paddingTop: 'var(--mantine-spacing-md)',
  },
};

function mergeChrome(overrides?: ModalStyles): ModalStyles {
  const extra = (overrides && typeof overrides === 'object' ? overrides : {}) as Record<string, React.CSSProperties>;
  const merged: Record<string, React.CSSProperties> = {};
  for (const key of new Set([...Object.keys(CHROME_STYLES), ...Object.keys(extra)])) {
    merged[key] = { ...CHROME_STYLES[key], ...extra[key] };
  }
  return merged as ModalStyles;
}

export interface AppModalProps extends Omit<ModalProps, 'title'> {
  icon?: React.ReactNode;
  title: React.ReactNode;
  sheetHeader?: (header: React.RefObject<HTMLDivElement | null>) => React.ReactNode;
}

const SHEET_BODY: React.CSSProperties = { display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0, padding: 0 };
const SHEET_SCROLLER: React.CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  padding: '0.75rem 1rem calc(1rem + var(--safe-bottom, 0px))',
};

export const AppModal: React.FC<AppModalProps> = ({
  icon,
  title,
  styles,
  centered = true,
  children,
  sheetHeader,
  ...rest
}) => {
  const handheld = useHandheld();
  const drawn = useDrawnClosed(handheld);
  const opened = rest.opened && drawn;
  const { deeper, header, transitionProps, inner, content } = useSheetPlace(opened, sheetHeader !== undefined);
  const up = useRef({ is: false, deeper });
  useLayoutEffect(() => { up.current = { is: opened && handheld, deeper }; });
  useLayoutEffect(() => () => { if (up.current.is) leaveBehind(header.current, up.current.deeper); }, [header]);
  const [written, setWritten] = useState(false);
  if (written && !rest.opened) setWritten(false);
  const held = handheld && written && sheetHeader === undefined;
  useBackCloses(rest.opened, rest.onClose, { ownSwipe: (handheld && deeper) || held });
  const chrome = mergeChrome(styles) as Record<string, React.CSSProperties>;
  const locked = rest.withCloseButton === false;
  return (
    <Modal
      centered={centered}
      styles={handheld
        ? { ...chrome, inner: { ...chrome.inner, ...inner }, content: { ...chrome.content, ...content }, header: { display: 'none' }, body: { ...chrome.body, ...SHEET_BODY } }
        : chrome}
      title={
        <Group gap={8} wrap="nowrap">
          {icon != null && (
            <Box c="var(--accent)" style={{ display: 'flex', flexShrink: 0 }}>
              {icon}
            </Box>
          )}
          <Text component="span" fz="var(--font-size-xl)" fw={700} c="var(--text-primary)">
            {title}
          </Text>
        </Group>
      }
      {...rest}
      opened={opened}
      {...(handheld ? {
        transitionProps,
        attributes: { ...rest.attributes, content: { 'data-grouped': '', ...rest.attributes?.content } },
        ...(deeper ? { withOverlay: false } : {}),
        ...(held ? { closeOnClickOutside: false } : {}),
      } : {})}
    >
      {handheld && (sheetHeader?.(header) ?? <SheetHeader ref={header} title={title} onClose={rest.onClose} deeper={deeper} locked={locked} held={held} />)}
      <InSheet value={handheld ? header : null}>
        {}
        <ToolbarButtonLookProvider look={TOOLBAR_BUTTON}>
          <Box style={handheld && !sheetHeader ? SHEET_SCROLLER : { display: 'contents' }} onInput={() => setWritten(true)}>{children}</Box>
        </ToolbarButtonLookProvider>
      </InSheet>
    </Modal>
  );
};
