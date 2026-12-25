import { createContext, use, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { MantineTransition } from '@mantine/core';
import { useHandheld } from '../hooks/useHandheld';
import { BACKDROP_OPACITY } from '../theme/mantineTheme';
import { isTextField } from './textContextMenu/textMenuTarget';

export const SHEET_CURVE = 'cubic-bezier(0.32, 0.72, 0, 1)';
export const SHEET_IN_MS = 500;
export const SHEET_OUT_MS = 350;

const FROM_BELOW: MantineTransition = { in: { transform: 'translateY(0)' }, out: { transform: 'translateY(100%)' }, transitionProperty: 'transform' };
const FROM_THE_RIGHT: MantineTransition = { in: { transform: 'translateX(0)' }, out: { transform: 'translateX(100%)' }, transitionProperty: 'transform' };

export const SHEET_TOP = 'max(var(--safe-top, 0px), 0.625rem)';
export const SHEET_MAX = `calc(100% - ${SHEET_TOP})`;

const AroundContext = createContext<RefObject<HTMLElement | null> | null>(null);
export const InSheet = AroundContext.Provider;

function darknessOf(box: HTMLElement): HTMLElement | null {
  const root = box.closest('.mantine-Modal-root, .mantine-Drawer-root');
  return root?.querySelector<HTMLElement>(':scope > .mantine-Modal-overlay, :scope > .mantine-Drawer-overlay') ?? null;
}

const DARKER = 'sheet-darker';

export function darken(box: HTMLElement, away: number, settle?: KeyframeAnimationOptions): void {
  const dark = darknessOf(box);
  if (!dark) return;
  for (const animation of dark.getAnimations?.() ?? []) if (animation.id === DARKER) animation.cancel();
  const was = dark.style.backgroundColor;
  dark.style.backgroundColor = away > 0 ? `rgb(0 0 0 / ${BACKDROP_OPACITY * (1 - Math.min(1, away))})` : '';
  if (settle && was) dark.animate({ backgroundColor: [was, `rgb(0 0 0 / ${BACKDROP_OPACITY})`] }, { ...settle, id: DARKER });
}

export function stayGone(box: HTMLElement): void {
  box.style.translate = '';
  darken(box, 0);
}

const going = new WeakMap<HTMLElement, number>();

export function whenGone(box: HTMLElement, afterMs: number, look: () => void): void {
  going.set(box, window.setTimeout(() => {
    going.delete(box);
    look();
  }, afterMs));
}

export function stopLeaving(box: HTMLElement): void {
  const timer = going.get(box);
  if (timer === undefined) return;
  window.clearTimeout(timer);
  going.delete(box);
  stayGone(box);
}

export function useDrawnClosed(handheld = true): boolean {
  const [turns, setTurns] = useState(handheld ? 0 : 2);
  useEffect(() => { if (turns < 2) setTurns(turns + 1); }, [turns]);
  return turns === 2;
}

export interface SheetPlace {
  deeper: boolean;
  header: RefObject<HTMLDivElement | null>;
  transitionProps: { transition: MantineTransition; duration: number; exitDuration: number; timingFunction: string };
  inner: CSSProperties;
  content: CSSProperties;
}

export function useSheetPlace(opened: boolean, tall = false): SheetPlace {
  const around = use(AroundContext);
  const header = useRef<HTMLDivElement>(null);
  const deeper = around !== null;
  const [cover, setCover] = useState(0);
  const handheld = useHandheld();
  useLayoutEffect(() => {
    const typedIn = document.activeElement;
    if (!opened || !handheld || !(typedIn instanceof HTMLElement)) return;
    if (isTextField(typedIn) || typedIn.isContentEditable) typedIn.blur();
  }, [opened, handheld]);
  useLayoutEffect(() => {
    const own = header.current?.closest<HTMLElement>('[role="dialog"]');
    if (opened && own) stopLeaving(own);
    const under = opened ? around?.current?.closest<HTMLElement>('[role="dialog"]') : null;
    if (!under) return undefined;
    const measure = (): void => setCover(under.offsetHeight);
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(under);
    return () => watcher.disconnect();
  }, [opened, around]);
  return {
    deeper,
    header,
    transitionProps: { transition: deeper ? FROM_THE_RIGHT : FROM_BELOW, duration: SHEET_IN_MS, exitDuration: SHEET_OUT_MS, timingFunction: SHEET_CURVE },
    inner: { top: 'var(--app-top, 0)', bottom: 'auto', height: 'var(--app-height, 100dvh)', padding: 0, alignItems: 'flex-end' },
    content: {
      display: 'flex',
      flex: '0 0 100%',
      flexDirection: 'column',
      height: tall ? SHEET_MAX : 'auto',
      minHeight: deeper ? `min(${cover}px, ${SHEET_MAX})` : undefined,
      maxHeight: SHEET_MAX,
      overflow: 'hidden',
      border: 0,
      borderRadius: '1.75rem 1.75rem 0 0',
      background: 'var(--mantine-color-body)',
    },
  };
}
