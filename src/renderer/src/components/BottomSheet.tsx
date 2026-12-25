import React, { useLayoutEffect, useRef, useState } from 'react';
import { Box, Drawer } from '@mantine/core';
import { Z_MODAL, Z_POPOVER } from '../config/zLayers';
import { useBackCloses } from '../hooks/useBackCloses';
import { SheetHeader } from './SheetHeader';
import { PageAndNext } from './SheetPages';
import { InSheet, SHEET_CURVE, SHEET_MAX, useDrawnClosed, useSheetPlace } from './sheetPlace';
import { prefersReducedMotion } from '../utils/motion';
import styles from './BottomSheet.module.css';

interface BottomSheetProps {
  opened: boolean;
  onClose: () => void;
  title: string;
  onBack?: () => void;
  next?: React.ReactNode | null;
  tall?: boolean;
  onClosed?: () => void;
  menu?: boolean;
  children: React.ReactNode;
}

const Growing: React.FC<{ header: React.RefObject<HTMLElement | null>; page: string; onGrow: (px: number) => void }> = ({ header, page, onGrow }) => {
  const last = useRef(0);
  const tallest = useRef(0);
  useLayoutEffect(() => {
    const box = header.current?.closest<HTMLElement>('[role="dialog"]');
    if (!box) return undefined;
    const watcher = new ResizeObserver(() => {
      last.current = box.offsetHeight;
      if (last.current <= tallest.current) return;
      tallest.current = last.current;
      onGrow(last.current);
    });
    watcher.observe(box);
    return () => {
      watcher.disconnect();
      onGrow(0);
    };
  }, [header, onGrow]);
  useLayoutEffect(() => {
    const box = header.current?.closest<HTMLElement>('[role="dialog"]');
    const more = box && last.current > 0 ? box.offsetHeight - last.current : 0;
    if (more > 0 && !prefersReducedMotion()) box?.animate([{ translate: `0 ${more}px` }, { translate: '0 0' }], { duration: 400, easing: SHEET_CURVE });
  }, [header, page]);
  return null;
};

export const BottomSheet: React.FC<BottomSheetProps> = ({ opened, onClose, title, onBack, next, tall = false, onClosed, menu = false, children }) => {
  const drawn = useDrawnClosed();
  const { deeper, header, transitionProps, inner, content } = useSheetPlace(opened && drawn, tall);
  const [least, setLeast] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = 0; }, [title]);
  useBackCloses(opened, onClose, { ownSwipe: deeper });
  useBackCloses(opened && onBack !== undefined && !menu, () => onBack?.());
  return (
    <Drawer
      opened={opened && drawn}
      onClose={onClose}
      onExitTransitionEnd={onClosed}
      position="bottom"
      size="auto"
      withCloseButton={false}
      zIndex={menu ? Z_POPOVER : Z_MODAL}
      transitionProps={transitionProps}
      {...(deeper ? { withOverlay: false } : {})}
      attributes={{ content: { 'aria-label': title, 'data-grouped': '', 'data-bottom-sheet': '' } }}
      styles={{ inner, content: deeper ? content : { ...content, minHeight: `min(${least}px, ${SHEET_MAX})` }, body: { display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0, padding: 0 } }}
    >
      <SheetHeader ref={header} title={title} onClose={onClose} onBack={onBack} deeper={deeper} tall={tall} />
      {!deeper && <Growing header={header} page={title} onGrow={setLeast} />}
      <InSheet value={header}>
        {menu
          ? children
          : next !== undefined
            ? <PageAndNext next={next}>{children}</PageAndNext>
            : <Box ref={body} className={styles.body}>{children}</Box>}
      </InSheet>
    </Drawer>
  );
};
