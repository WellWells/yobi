let active = false;
let dragged: readonly string[] = [];

export function markInternalFileDrag(paths: readonly string[] = []): void {
  active = true;
  dragged = [...paths];
}

export function isInternalFileDrag(): boolean {
  return active;
}

export function internalDragPaths(): readonly string[] {
  return active ? dragged : [];
}

export function clearInternalFileDrag(): void {
  active = false;
  dragged = [];
}

export function isLeavingWindow(event: { clientX: number; clientY: number }, width: number, height: number): boolean {
  return event.clientX <= 0 || event.clientY <= 0 || event.clientX >= width || event.clientY >= height;
}
