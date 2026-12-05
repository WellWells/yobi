export interface PlacementRect {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

export interface PlacementBounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export type PlacementSide = 'above' | 'below' | 'over';

export interface Placement {
  side: PlacementSide;
  left: number;
  top: number;
  maxHeight: number;
}

export const PLACEMENT_EDGE = 12;
export const PLACEMENT_GAP = 10;
export const PLACEMENT_MIN_HEIGHT = 152;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function placeSelectionBar(args: {
  rect: PlacementRect;
  bounds: PlacementBounds;
  width: number;
  height: number;
  unfolded: boolean;
}): Placement {
  const { rect, bounds, height, unfolded } = args;
  const inner = {
    top: bounds.top + PLACEMENT_EDGE,
    bottom: bounds.bottom - PLACEMENT_EDGE,
    left: bounds.left + PLACEMENT_EDGE,
    right: bounds.right - PLACEMENT_EDGE,
  };
  const width = Math.min(args.width, inner.right - inner.left);
  const centred = clamp(rect.left + rect.width / 2 - width / 2, inner.left, inner.right - width);
  const roomAbove = rect.top - PLACEMENT_GAP - inner.top;
  const roomBelow = inner.bottom - (rect.bottom + PLACEMENT_GAP);
  const full = Math.max(inner.bottom - inner.top, PLACEMENT_MIN_HEIGHT);

  if (!unfolded) {
    const above = roomAbove >= height || roomAbove > roomBelow;
    return above
      ? { side: 'above', left: centred, top: Math.max(rect.top - PLACEMENT_GAP, inner.top + height), maxHeight: Math.max(roomAbove, PLACEMENT_MIN_HEIGHT) }
      : { side: 'below', left: centred, top: Math.min(rect.bottom + PLACEMENT_GAP, inner.bottom - height), maxHeight: Math.max(roomBelow, PLACEMENT_MIN_HEIGHT) };
  }

  if (roomBelow >= height) return { side: 'below', left: centred, top: rect.bottom + PLACEMENT_GAP, maxHeight: roomBelow };
  if (roomAbove >= height) return { side: 'above', left: centred, top: rect.top - PLACEMENT_GAP, maxHeight: roomAbove };

  const tall = Math.min(height, full);
  const top = roomBelow >= roomAbove
    ? clamp(rect.bottom + PLACEMENT_GAP, inner.top, inner.bottom - tall)
    : clamp(rect.top - PLACEMENT_GAP - tall, inner.top, inner.bottom - tall);
  return { side: 'over', left: centred, top, maxHeight: full };
}
