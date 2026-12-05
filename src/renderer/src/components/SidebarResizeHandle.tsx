import { useEffect, useRef, useState, type RefObject } from 'react';
import { Box } from '@mantine/core';
import { useShallow } from 'zustand/react/shallow';
import { ResizeHandle } from './ResizeHandle';
import { RAIL_WIDTH } from './SidebarRail';
import { TOP_ROW_HEIGHT } from './PanelToolbar';
import { useSidebarLayoutStore } from '../store/sidebarLayoutStore';
import { useSystemTextScale } from '../styles/systemTextScale';
import {
  SIDEBAR_FOLD_BELOW, SIDEBAR_WIDTH_DEFAULT, SIDEBAR_WIDTH_MIN, sidebarWidthCss, sidebarWidthMax,
} from './sidebarWidth';

interface SidebarResizeHandleProps {
  pane: RefObject<HTMLElement | null>;
  folded: boolean;
  onFold: (folded: boolean) => void;
  label: string;
}

function useWindowCap(): number {
  const scale = useSystemTextScale();
  const [cap, setCap] = useState(() => sidebarWidthMax(window.innerWidth / scale));
  useEffect(() => {
    const update = (): void => setCap(sidebarWidthMax(window.innerWidth / scale));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [scale]);
  return cap;
}

export function SidebarResizeHandle({ pane, folded, onFold, label }: SidebarResizeHandleProps): React.JSX.Element {
  const { width, setWidth } = useSidebarLayoutStore(useShallow((s) => ({ width: s.width, setWidth: s.setWidth })));
  const cap = useWindowCap();
  const foldedNow = useRef(folded);
  foldedNow.current = folded;

  function resize(next: number, done: boolean): void {
    if (done) {
      setWidth(next);
      return;
    }
    if (pane.current) pane.current.style.width = sidebarWidthCss(next);
  }

  function pull(next: number): boolean {
    if (next < SIDEBAR_FOLD_BELOW) {
      if (!foldedNow.current) {
        foldedNow.current = true;
        if (pane.current) pane.current.style.width = sidebarWidthCss(useSidebarLayoutStore.getState().width);
        onFold(true);
      }
      return true;
    }
    if (!foldedNow.current) return false;
    foldedNow.current = false;
    setWidth(Math.min(cap, Math.max(SIDEBAR_WIDTH_MIN, next)));
    onFold(false);
    return true;
  }

  return (
    <Box pos="relative" w={0} style={{ flexShrink: 0 }}>
      <ResizeHandle
        edge="right"
        width={folded ? RAIL_WIDTH : Math.min(width, cap)}
        min={SIDEBAR_WIDTH_MIN}
        max={cap}
        label={label}
        onResize={resize}
        onPull={pull}
        onReset={folded ? undefined : () => setWidth(SIDEBAR_WIDTH_DEFAULT)}
        pointerOnly={folded}
        top={TOP_ROW_HEIGHT}
      />
    </Box>
  );
}
