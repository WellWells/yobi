export interface Size { w: number; h: number }
export interface Point { x: number; y: number }

export type Zoom = number | 'fit';

const MAX_ZOOM_LEVEL = 7;

export const WHEEL_STEP = 100;

export function levelScale(level: number): number {
  return level >= 0 ? level + 1 : 1 / (1 - level);
}

export function fitScale(natural: Size, room: Size): number {
  if (natural.w <= 0 || natural.h <= 0 || room.w <= 0 || room.h <= 0) return 1;
  return Math.min(room.w / natural.w, room.h / natural.h);
}

export function initialZoom(natural: Size, room: Size): Zoom {
  return natural.w > room.w || natural.h > room.h ? 'fit' : 0;
}

export function zoomScale(zoom: Zoom, fit: number): number {
  return zoom === 'fit' ? fit : levelScale(zoom);
}

export function stepZoom(zoom: Zoom, fit: number, direction: 1 | -1): Zoom {
  const stops: Zoom[] = [];
  for (let level = -MAX_ZOOM_LEVEL; level <= MAX_ZOOM_LEVEL; level++) stops.push(level);
  if (!stops.some((stop) => zoomScale(stop, fit) === fit)) stops.push('fit');
  stops.sort((a, b) => zoomScale(a, fit) - zoomScale(b, fit));
  const scale = zoomScale(zoom, fit);
  const current = stops.findIndex((stop) => zoomScale(stop, fit) === scale);
  return stops[Math.min(stops.length - 1, Math.max(0, current + direction))];
}

export function toggleZoom(zoom: Zoom): Zoom {
  return zoom === 0 ? 'fit' : 0;
}

export function clampOffset(offset: Point, shown: Size, room: Size): Point {
  const axis = (value: number, size: number, space: number): number => {
    if (size <= space) return 0;
    const limit = (size - space) / 2;
    return Math.min(limit, Math.max(-limit, value));
  };
  return { x: axis(offset.x, shown.w, room.w), y: axis(offset.y, shown.h, room.h) };
}

export function zoomAt(offset: Point, anchor: Point, fromScale: number, toScale: number): Point {
  const ratio = toScale / fromScale;
  return { x: anchor.x - (anchor.x - offset.x) * ratio, y: anchor.y - (anchor.y - offset.y) * ratio };
}

export function wheelSteps(total: number, deltaX: number, deltaY: number): { total: number; step: -1 | 0 | 1 } {
  if (Math.abs(deltaX) > Math.abs(deltaY)) return { total: 0, step: 0 };
  const sum = total === 0 || Math.sign(total) === Math.sign(deltaY) ? total + deltaY : deltaY;
  if (Math.abs(sum) < WHEEL_STEP) return { total: sum, step: 0 };
  return { total: 0, step: sum > 0 ? 1 : -1 };
}

export type ViewerKeyAction = 'previous' | 'next' | 'playPause' | 'back' | 'forward';

export function viewerKeyAction(
  event: Pick<KeyboardEvent, 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
  video: boolean,
): ViewerKeyAction | null {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.key === 'ArrowLeft') return 'previous';
  if (event.key === 'ArrowRight') return 'next';
  if (!video) return null;
  const key = event.key.toLowerCase();
  if (key === ' ' || key === 'k') return 'playPause';
  if (key === 'j') return 'back';
  if (key === 'l') return 'forward';
  return null;
}
