export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

export interface DisplayLike {
  id: number;
  bounds: Rect;
  scaleFactor: number;
}

export const MIN_SELECTION_DIP = 4;

export function physicalSize(display: DisplayLike): Size {
  return {
    width: Math.round(display.bounds.width * display.scaleFactor),
    height: Math.round(display.bounds.height * display.scaleFactor),
  };
}

export function captureRequestSize(displays: readonly DisplayLike[]): Size {
  let width = 1;
  let height = 1;
  for (const display of displays) {
    const size = physicalSize(display);
    width = Math.max(width, size.width);
    height = Math.max(height, size.height);
  }
  return { width, height };
}

export function downscaleTarget(image: Size, display: DisplayLike): Size | null {
  const native = physicalSize(display);
  if (image.width <= native.width + 1 && image.height <= native.height + 1) return null;
  return native;
}

export function displayAtPoint<D extends DisplayLike>(displays: readonly D[], point: Point): D | undefined {
  let nearest: D | undefined;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const display of displays) {
    const { x, y, width, height } = display.bounds;
    const dx = point.x < x ? x - point.x : point.x >= x + width ? point.x - (x + width - 1) : 0;
    const dy = point.y < y ? y - point.y : point.y >= y + height ? point.y - (y + height - 1) : 0;
    const distance = dx * dx + dy * dy;
    if (distance === 0) return display;
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearest = display;
    }
  }
  return nearest;
}

export function clampToArea(rect: Rect, area: Size): Rect {
  const finite = [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite);
  if (!finite) return { x: 0, y: 0, width: 0, height: 0 };
  const left = Math.min(Math.max(rect.x, 0), area.width);
  const top = Math.min(Math.max(rect.y, 0), area.height);
  const right = Math.min(Math.max(rect.x + rect.width, 0), area.width);
  const bottom = Math.min(Math.max(rect.y + rect.height, 0), area.height);
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

export function isUsableSelection(rect: Rect): boolean {
  return rect.width >= MIN_SELECTION_DIP && rect.height >= MIN_SELECTION_DIP;
}

export function cropRectInImage(selection: Rect, viewport: Size, image: Size): Rect | null {
  if (!(viewport.width > 0 && viewport.height > 0 && image.width > 0 && image.height > 0)) return null;
  const clamped = clampToArea(selection, viewport);
  if (!isUsableSelection(clamped)) return null;
  const sx = image.width / viewport.width;
  const sy = image.height / viewport.height;
  const left = Math.max(0, Math.floor(clamped.x * sx));
  const top = Math.max(0, Math.floor(clamped.y * sy));
  const right = Math.min(image.width, Math.ceil((clamped.x + clamped.width) * sx));
  const bottom = Math.min(image.height, Math.ceil((clamped.y + clamped.height) * sy));
  if (right - left < 1 || bottom - top < 1) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function matchSourcesToDisplays<S extends { display_id: string }, D extends DisplayLike>(
  sources: readonly S[],
  displays: readonly D[],
): Array<{ display: D; source: S }> {
  const byId = new Map(sources.filter((source) => source.display_id).map((source) => [source.display_id, source]));
  const pairs: Array<{ display: D; source: S }> = [];
  displays.forEach((display, index) => {
    const source = byId.get(String(display.id)) ?? (byId.size === 0 ? sources[index] : undefined);
    if (source) pairs.push({ display, source });
  });
  return pairs;
}
