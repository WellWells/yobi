import React, { useEffect, useRef } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { useMergedRef } from '@mantine/hooks';
import { ExternalLink, X } from 'lucide-react';
import { AtComputer } from '../../components/AtComputer';
import { ToolbarIconButton } from '../../components/PanelToolbar';
import { Z_COVER_PANEL } from '../../config/zLayers';
import { isComposingKey } from '../../utils/imeKeys';
import { clampWidth, KB_PANEL_MAX, KB_PANEL_MIN } from './knowledgeColumns';
import { splitKnowledgePath } from './knowledgeFileRows';

export const KB_PANEL_INSET = 28;

export function underPanel(covered: boolean): { inert: boolean; style: React.CSSProperties } {
  return { inert: covered, style: covered ? { visibility: 'hidden' } : {} };
}

interface KnowledgeFilePanelProps {
  rel: string;
  width: number;
  covers: boolean;
  onResize: (width: number, done: boolean) => void;
  onOpenFile?: () => void;
  onClose: () => void;
  top?: React.ReactNode;
  panelRef?: React.Ref<HTMLDivElement>;
  children: React.ReactNode;
  t: (key: string) => string;
}

export const KnowledgeFilePanel: React.FC<KnowledgeFilePanelProps> = ({
  rel, width, covers, onResize, onOpenFile, onClose, top, panelRef, children, t,
}) => {
  const own = useRef<HTMLDivElement>(null);
  const ref = useMergedRef(own, panelRef);
  useEffect(() => {
    const at = document.activeElement;
    if (covers && (!at || at === document.body || at.closest('[inert]'))) own.current?.focus({ preventScroll: true });
  }, [covers]);
  useEffect(() => {
    const panel = own.current;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || isComposingKey(event)) return;
      event.stopPropagation();
      onClose();
    };
    panel?.addEventListener('keydown', onKey);
    return () => panel?.removeEventListener('keydown', onKey);
  }, [onClose]);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const draggedTo = (x: number, start: { x: number; width: number }): number => clampWidth(start.width + start.x - x, KB_PANEL_MIN, KB_PANEL_MAX);

  return (
    <Stack
      component="section"
      aria-label={t('a11y.c.fileDetail')}
      data-region="panel"
      ref={ref}
      tabIndex={-1}
      gap={0}
      w={width}
      h="100%"
      bg="var(--page-bg)"
      style={{
        position: 'relative',
        borderLeft: '1px solid var(--mantine-color-default-border)',
        outline: 'none',
        flexShrink: 0,
        overflow: 'hidden',
        ...(covers ? { position: 'absolute', inset: 0, borderLeft: 'none', zIndex: Z_COVER_PANEL } : {}),
      }}
    >
      {}
      {!covers && (
        <Box
          role="separator"
          aria-orientation="vertical"
          aria-label={t('kb.page.panelResize')}
          pos="absolute"
          top={0}
          bottom={0}
          left={0}
          w={6}
          style={{ cursor: 'col-resize', zIndex: 2, touchAction: 'none' }}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, width };
          }}
          onPointerMove={(event) => {
            const start = drag.current;
            if (start) onResize(draggedTo(event.clientX, start), false);
          }}
          onPointerUp={(event) => {
            const start = drag.current;
            drag.current = null;
            if (start) onResize(draggedTo(event.clientX, start), true);
          }}
        />
      )}
      {top}
      {}
      <Group gap={6} wrap="nowrap" align="flex-start" px={14} py={10}>
        <Text fw={600} fz="var(--font-size-md)" flex={1} miw={0} title={rel} style={{ overflowWrap: 'anywhere' }}>{splitKnowledgePath(rel).name}</Text>
        {onOpenFile && (
          <AtComputer as="nothing">
            <ToolbarIconButton icon={ExternalLink} label={t('kb.page.openFile')} onClick={onOpenFile} />
          </AtComputer>
        )}
        <ToolbarIconButton icon={X} label={t('kb.page.closeDetail')} onClick={onClose} />
      </Group>
      {children}
    </Stack>
  );
};
