import { useEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Box } from '@mantine/core';
import { useSystemTextScale } from '../styles/systemTextScale';
import { noDrag } from './titlebar/constants';

export const RESIZE_KEY_STEP = 16;
const GRIP = 8;

interface ResizeHandleProps {
  edge: 'left' | 'right';
  width: number;
  min: number;
  max: number;
  label: string;
  onResize: (width: number, done: boolean) => void;
  onPull?: (width: number) => boolean;
  onReset?: () => void;
  pointerOnly?: boolean;
  top?: number;
}

export function ResizeHandle(props: ResizeHandleProps): React.JSX.Element {
  const { edge, width, min, max, label, onReset, pointerOnly = false, top = 0 } = props;
  const latest = useRef(props);
  latest.current = props;
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const outward = edge === 'right' ? 1 : -1;
  const scale = useSystemTextScale();

  function clamp(next: number): number {
    const { min: low, max: high } = latest.current;
    return Math.round(Math.min(high, Math.max(low, next)));
  }

  function start(event: ReactPointerEvent<HTMLElement>): void {
    if (event.button !== 0 || stop.current) return;
    event.preventDefault();
    const target = event.currentTarget;
    const { clientX: startX, pointerId } = event;
    const startWidth = width;
    const startScale = scale;
    const { cursor, userSelect } = document.body.style;
    let last: number | null = null;
    function move(next: PointerEvent): void {
      if (next.pointerId !== pointerId) return;
      const pulled = startWidth + ((next.clientX - startX) * outward) / startScale;
      if (latest.current.onPull?.(pulled)) {
        last = null;
        return;
      }
      last = clamp(pulled);
      latest.current.onResize(last, false);
    }
    function end(next: PointerEvent): void {
      if (next.pointerId === pointerId) cleanup();
    }
    function cleanup(): void {
      stop.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('blur', cleanup);
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
      if (target.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId);
      if (last !== null) latest.current.onResize(last, true);
    }
    stop.current = cleanup;
    target.setPointerCapture?.(pointerId);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('blur', cleanup);
  }

  function keyDown(event: KeyboardEvent<HTMLElement>): void {
    const step = event.key === 'ArrowRight' ? RESIZE_KEY_STEP : event.key === 'ArrowLeft' ? -RESIZE_KEY_STEP : null;
    const next = step !== null ? width + step * outward
      : event.key === 'Home' ? min
        : event.key === 'End' ? max : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    latest.current.onResize(clamp(next), true);
  }

  const separator = pointerOnly
    ? { 'aria-hidden': true }
    : {
      role: 'separator',
      'aria-orientation': 'vertical',
      'aria-label': label,
      'aria-valuemin': min,
      'aria-valuemax': max,
      'aria-valuenow': width,
      tabIndex: 0,
      onKeyDown: keyDown,
    } as const;

  return (
    <Box
      {...separator}
      pos="absolute"
      top={top}
      bottom={0}
      {...(edge === 'right' ? { right: -GRIP / 2 } : { left: -GRIP / 2 })}
      w={GRIP}
      style={{ ...noDrag, cursor: 'col-resize', touchAction: 'none', zIndex: 2 }}
      onPointerDown={start}
      onLostPointerCapture={() => stop.current?.()}
      onDoubleClick={onReset}
    />
  );
}
