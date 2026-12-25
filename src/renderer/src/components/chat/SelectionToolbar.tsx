import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box, Button, Divider, Group, NavLink, ScrollArea, Text } from '@mantine/core';
import { Menu } from '../AppMenu';
import { useMergedRef } from '@mantine/hooks';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import type { CitationSource } from '../../../../shared/citations';
import { citationHost } from '../../../../shared/citations';
import { useHandheld } from '../../hooks/useHandheld';
import { usePressOutside } from '../../hooks/usePressOutside';
import { WRITING_PANEL_HEIGHT } from './WritingToolsPanel';
import { PLACEMENT_EDGE, placeSelectionBar, type PlacementBounds } from './selectionPlacement';

export interface SelectionAction {
  id: string;
  label: string;
  Icon: LucideIcon;
  run: () => void;
  expands?: boolean;
  active?: boolean;
  hoverMenu?: SelectionHoverMenu;
}

export interface SelectionHoverMenu {
  content: React.ReactNode;
  onOpenChange?: (opened: boolean) => void;
}

export interface SelectionRect {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

interface SelectionToolbarProps {
  rect: SelectionRect;
  actions: SelectionAction[];
  sources: CitationSource[];
  sourcesOpen: boolean;
  sourcesLabel: string;
  onOpenSource: (url: string) => void;
  panel?: React.ReactNode;
  panelHeight?: number;
  bounds?: PlacementBounds;
  t: (key: string) => string;
}

const MAX_WIDTH = 460;
const EDGE_MARGIN = PLACEMENT_EDGE;
const COLLAPSED_HEIGHT = 38;
const EXPANDED_HEIGHT = 268;

const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 200;
const MENU_SURFACES = '.mantine-Menu-dropdown, .mantine-Drawer-root';

const HoverMenuAction: React.FC<{
  menu: SelectionHoverMenu;
  run: () => void;
  button: (onClick: () => void) => React.ReactElement;
}> = ({ menu, run, button }) => {
  const [opened, setOpened] = useState(false);
  const targetRef = useRef<HTMLDivElement>(null);
  const onOpenChange = useRef(menu.onOpenChange);
  onOpenChange.current = menu.onOpenChange;

  const set = useCallback((next: boolean): void => {
    setOpened(next);
    onOpenChange.current?.(next);
  }, []);

  const change = (next: boolean): void => {
    const active = document.activeElement;
    const typing = active instanceof HTMLInputElement && Boolean(active.closest(MENU_SURFACES));
    if (!next && typing) return;
    set(next);
  };

  usePressOutside([targetRef], () => set(false), opened);

  useEffect(() => () => onOpenChange.current?.(false), []);

  return (
    <Menu
      trigger="hover"
      openDelay={HOVER_OPEN_DELAY_MS}
      closeDelay={HOVER_CLOSE_DELAY_MS}
      opened={opened}
      onChange={change}
      position="bottom-start"
      offset={4}
      withinPortal
      shadow="md"
      trapFocus={false}
    >
      <Menu.Target>
        <Box ref={targetRef} style={{ display: 'flex', flexShrink: 0 }}>
          {button(() => {
            set(false);
            run();
          })}
        </Box>
      </Menu.Target>
      <Menu.Dropdown miw={220}>{menu.content}</Menu.Dropdown>
    </Menu>
  );
};

export const SelectionToolbar = React.forwardRef<HTMLDivElement, SelectionToolbarProps>(({
  rect,
  actions,
  sources,
  sourcesOpen,
  sourcesLabel,
  onOpenSource,
  panel,
  panelHeight = WRITING_PANEL_HEIGHT,
  bounds,
  t,
}, ref) => {
  const handheld = useHandheld();
  const extra = panel ? panelHeight : sourcesOpen ? EXPANDED_HEIGHT - COLLAPSED_HEIGHT : 0;
  const boxRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(ref, boxRef);
  const [size, setSize] = useState({ box: MAX_WIDTH, row: 0 });
  useLayoutEffect(() => {
    const box = boxRef.current?.offsetWidth ?? MAX_WIDTH;
    const row = rowRef.current?.scrollWidth ?? 0;
    setSize((prev) => (prev.box === box && prev.row === row ? prev : { box, row }));
  });
  const maxWidth = Math.min(Math.max(MAX_WIDTH, size.row), window.innerWidth - EDGE_MARGIN * 2);
  const placement = placeSelectionBar({
    rect,
    bounds: bounds ?? { top: 0, bottom: window.innerHeight, left: 0, right: window.innerWidth },
    width: Math.min(size.box, maxWidth),
    height: COLLAPSED_HEIGHT + extra,
    unfolded: Boolean(panel),
  });

  return (
    <Box
      ref={mergedRef}
      pos="fixed"
      bg="var(--bg-popup)"
      data-placement={placement.side}
      style={{
        top: placement.top,
        left: placement.left,
        maxWidth,
        zIndex: 130,
        display: 'flex',
        flexDirection: 'column',
        maxHeight: placement.maxHeight,
        transform: placement.side === 'above' ? 'translateY(-100%)' : undefined,
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-popup)',
        overflow: 'hidden',
      }}
    >
      {}
      <Group
        ref={rowRef}
        gap={0}
        wrap="nowrap"
        align="stretch"
        style={{ flexShrink: 0, overflowX: handheld ? 'auto' : undefined }}
        onMouseDown={(event) => {
          if (event.currentTarget.contains(event.target as Node)) event.preventDefault();
        }}
      >
        {actions.map(({ id, label, Icon, run, expands, active, hoverMenu }, index) => {
          const button = (onClick: () => void): React.ReactElement => (
            <Button
              variant={active ? 'light' : 'subtle'}
              size="compact-sm"
              radius={0}
              h={COLLAPSED_HEIGHT}
              px={12}
              c="var(--text-primary)"
              style={{ flexShrink: 0 }}
              leftSection={handheld ? undefined : <Icon size={14} />}
              rightSection={expands || (hoverMenu && !handheld) ? <ChevronDown size={12} /> : undefined}
              aria-label={label}
              aria-expanded={expands ? Boolean(active) : undefined}
              onClick={onClick}
              styles={{
                label: { fontSize: 'var(--font-size-base)', fontWeight: 500 },
                section: { marginInlineEnd: 6, color: 'var(--text-muted)' },
              }}
            >
              {label}
            </Button>
          );
          return (
            <React.Fragment key={id}>
              {index > 0 && <Box my={7} w={1} bg="var(--border)" style={{ flexShrink: 0 }} />}
              {hoverMenu ? <HoverMenuAction menu={hoverMenu} run={run} button={button} /> : button(run)}
            </React.Fragment>
          );
        })}
      </Group>

      {panel && (
        <>
          <Divider color="var(--border)" style={{ flexShrink: 0 }} />
          {}
          <Box style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0 }}>{panel}</Box>
        </>
      )}

      {!panel && sourcesOpen && sources.length > 0 && (
        <>
          <Divider color="var(--border)" />
          <Text px={14} pt={10} pb={6} fz="var(--font-size-sm)" fw={600} c="var(--text-muted)">
            {sourcesLabel}
          </Text>
          <ScrollArea.Autosize mah={EXPANDED_HEIGHT - COLLAPSED_HEIGHT - 34} type="auto">
            {sources.map((source) => (
              <NavLink
                key={source.id}
                component="button"
                type="button"
                label={source.title}
                description={citationHost(source.url)}
                px={14}
                py={7}
                leftSection={(
                  <Text fz="var(--font-size-sm)" fw={700} c="var(--text-muted)" w={14} ta="center">
                    {source.id}
                  </Text>
                )}
                aria-label={`${t('chat.selection.openSource')} ${source.title}`}
                onClick={() => onOpenSource(source.url)}
              />
            ))}
          </ScrollArea.Autosize>
        </>
      )}
    </Box>
  );
});

SelectionToolbar.displayName = 'SelectionToolbar';
