import type { InputEvent } from 'electron';
import { IPC } from '../shared/types';
import type { TrackpadGestureEvent } from '../shared/types';

const FORWARDED_PHASES: Partial<Record<InputEvent['type'], TrackpadGestureEvent['phase']>> = {
  gestureScrollBegin: 'begin',
  gestureScrollEnd: 'end',
};

export function trackpadGesturePhase(type: InputEvent['type']): TrackpadGestureEvent['phase'] | null {
  return FORWARDED_PHASES[type] ?? null;
}

export interface GestureSource {
  on(event: 'input-event', listener: (event: Electron.Event, input: InputEvent) => void): unknown;
  send(channel: string, ...args: unknown[]): void;
  isDestroyed(): boolean;
}

export function forwardTrackpadGestures(contents: GestureSource, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'darwin') return false;
  contents.on('input-event', (_event, input) => {
    const phase = trackpadGesturePhase(input.type);
    if (!phase || contents.isDestroyed()) return;
    const payload: TrackpadGestureEvent = { phase };
    contents.send(IPC.TRACKPAD_GESTURE, payload);
  });
  return true;
}
