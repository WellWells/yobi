import React, { useLayoutEffect } from 'react';
import { Box, Group } from '@mantine/core';
import { useDragScroll, useWheelScrollsSideways } from '../../hooks/useDragScroll';
import { useScrollEnds } from '../../hooks/useScrollEnds';
import { SCROLL_CHEVRON_SLOT, ScrollChevron } from '../../components/ScrollChevron';
import { handleRovingKey } from '../../utils/rovingFocus';
import classes from './SettingsTabStrip.module.css';

const REVEAL_MARGIN = 8 + SCROLL_CHEVRON_SLOT;

interface SettingsTabStripProps {
  activeKey: string;
  label: string;
  children: React.ReactNode;
}

export const SettingsTabStrip: React.FC<SettingsTabStripProps> = ({ activeKey, label, children }) => {
  const { ref: stripRef, ends, measure, page } = useScrollEnds<HTMLDivElement>();
  const dragScroll = useDragScroll();
  useWheelScrollsSideways(stripRef);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector('[data-active]');
    if (!strip || !tab) return;
    const row = strip.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left < row.left) strip.scrollLeft += box.left - row.left - REVEAL_MARGIN;
    else if (box.right > row.right) strip.scrollLeft += box.right - row.right + REVEAL_MARGIN;
  }, [activeKey, stripRef]);

  return (
    <Group gap={4} wrap="nowrap" px={12} pb={8} style={{ flexShrink: 0 }}>
      {ends.back && <ScrollChevron direction="back" onClick={() => page(-1)} />}
      <Box
        ref={stripRef}
        component="nav"
        aria-label={label}
        className={classes.strip}
        flex={1}
        miw={0}
        onScroll={measure}
        onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => handleRovingKey(e, '[data-nav-item]', 'horizontal')}
        {...dragScroll}
      >
        {children}
      </Box>
      {ends.forward && <ScrollChevron direction="forward" onClick={() => page(1)} />}
    </Group>
  );
};
