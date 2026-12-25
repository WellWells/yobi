const LOCK_PX = 8;
const SIDEWAYS = 1.2;
const FLICK = 0.3;
const SPEED_MS = 100;

interface Point { x: number; y: number; at: number }

export function opensAfter(shown: number, speed: number): boolean {
  return Math.abs(speed) > FLICK ? speed > 0 : shown > 0.5;
}

export function keepsItsTouch(target: EventTarget | null, frame: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  if (target === document.activeElement && target.matches('input, textarea, [contenteditable]')) return true;
  if (document.getSelection()?.isCollapsed === false) return true;
  const own = target.closest('[data-own-swipe], .mantine-Slider-root');
  return own !== null && own !== frame && frame.contains(own);
}

function isTaken(target: EventTarget | null, frame: HTMLElement, toRight: boolean): boolean {
  if (keepsItsTouch(target, frame)) return true;
  for (let box = target instanceof Element ? target : null; box && box !== frame; box = box.parentElement) {
    const room = box.scrollWidth - box.clientWidth;
    if (room <= 1 || !/^(?:auto|scroll)$/.test(getComputedStyle(box).overflowX)) continue;
    if (toRight ? box.scrollLeft > 1 : box.scrollLeft < room - 1) return true;
  }
  return false;
}

export interface SideSwipe {
  wants: (toRight: boolean) => boolean;
  onFollow: (px: number) => void;
  onLetGo: (px: number, speed: number | null) => void;
}

export function followSideSwipe(frame: HTMLElement, swipe: SideSwipe): () => void {
  let from: Point | null = null;
  let trail: Point[] = [];
  let following = false;

  const point = (event: TouchEvent): Point => ({ x: event.touches[0].clientX, y: event.touches[0].clientY, at: event.timeStamp });
  const letGo = (speed: number | null): void => {
    const px = from && trail.length > 0 ? trail[trail.length - 1].x - from.x : 0;
    from = null;
    if (!following) return;
    following = false;
    swipe.onLetGo(px, speed);
  };

  const start = (event: TouchEvent): void => {
    if (event.touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.01) { letGo(null); return; }
    from = point(event);
    trail = [from];
  };
  const move = (event: TouchEvent): void => {
    if (!from) return;
    const at = point(event);
    if (!following) {
      const right = at.x - from.x;
      const down = Math.abs(at.y - from.y);
      if (Math.max(Math.abs(right), down) < LOCK_PX) return;
      if (!event.cancelable || Math.abs(right) < down * SIDEWAYS || !swipe.wants(right > 0) || isTaken(event.target, frame, right > 0)) {
        from = null;
        return;
      }
      following = true;
      from = at;
    }
    event.preventDefault();
    trail = [...trail.filter(({ at: then }) => at.at - then < SPEED_MS), at];
    swipe.onFollow(at.x - from.x);
  };
  const end = (event: TouchEvent): void => {
    const [touch] = event.changedTouches;
    if (following) trail.push({ x: touch.clientX, y: touch.clientY, at: event.timeStamp });
    const last = trail[trail.length - 1];
    const first = trail.filter(({ at }) => event.timeStamp - at < SPEED_MS)[0] ?? last;
    letGo(last && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0);
  };
  const cancel = (): void => letGo(null);

  frame.addEventListener('touchstart', start, { passive: true });
  frame.addEventListener('touchmove', move, { passive: false });
  frame.addEventListener('touchend', end);
  frame.addEventListener('touchcancel', cancel);
  return () => {
    letGo(null);
    frame.removeEventListener('touchstart', start);
    frame.removeEventListener('touchmove', move);
    frame.removeEventListener('touchend', end);
    frame.removeEventListener('touchcancel', cancel);
  };
}
