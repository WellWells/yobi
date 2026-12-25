import { useEffect, useRef, type RefObject } from 'react';

const MAX_DELTA = 25;
const RATE = 0.01;
const SAME_GESTURE_MS = 400;

let readingZoomAt = Number.NEGATIVE_INFINITY;

export function noteReadingZoom(event: Pick<WheelEvent, 'timeStamp'>): void {
  readingZoomAt = event.timeStamp;
}

export type WidgetZoom = (factor: number, pointer: { clientX: number; clientY: number }) => boolean;

type ZoomWheelEvent = Pick<WheelEvent, 'ctrlKey' | 'metaKey' | 'deltaY' | 'timeStamp' | 'clientX' | 'clientY' | 'preventDefault' | 'stopPropagation'>;

export function widgetWheel(zoom: WidgetZoom): (event: ZoomWheelEvent) => void {
  let total = 0;
  return (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    if (event.timeStamp - readingZoomAt < SAME_GESTURE_MS) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = Math.max(-MAX_DELTA, Math.min(MAX_DELTA, event.deltaY));
    total = Math.sign(total) === Math.sign(delta) ? total + delta : delta;
    if (total !== 0 && zoom(Math.exp(-total * RATE), event)) total = 0;
  };
}

export function useWidgetZoom(ref: RefObject<HTMLElement | null>, zoom: WidgetZoom): void {
  const latest = useRef(zoom);
  latest.current = zoom;
  useEffect(() => {
    const area = ref.current;
    if (!area) return undefined;
    const onWheel = widgetWheel((factor, pointer) => latest.current(factor, pointer));
    area.addEventListener('wheel', onWheel, { passive: false });
    return () => area.removeEventListener('wheel', onWheel);
  }, [ref]);
}
