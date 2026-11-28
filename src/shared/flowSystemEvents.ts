import type { SystemEvent, SystemOccurrence } from './types';

/**
 * Screen lock and unlock come from the OS session (WTS on Windows, the distributed notification
 * on macOS); Electron reports neither on Linux. Startup and wake work everywhere.
 */
const LOCK_PLATFORMS: readonly string[] = ['win32', 'darwin'];

/**
 * A fresh sign-in never reports an unlock (Yobi is not running yet; Windows and macOS only send
 * it for a session that was locked), and an unlock never restarts Yobi. Getting into the computer
 * is therefore the two together.
 */
const SIGNIN_OCCURRENCES: readonly SystemOccurrence[] = ['startup', 'unlock'];

/** Signing in still works where the OS reports no unlock: the startup half does. */
export function systemEventSupported(event: SystemEvent, platform: string): boolean {
  return event === 'lock' || event === 'unlock' ? LOCK_PLATFORMS.includes(platform) : true;
}

/** Whether a flow waiting on `event` runs for what just happened. */
export function systemEventMatches(event: SystemEvent, occurrence: SystemOccurrence): boolean {
  return event === 'signin' ? SIGNIN_OCCURRENCES.includes(occurrence) : event === occurrence;
}

/** What a system trigger picked in the editor starts with. */
export const NEW_SYSTEM_EVENT: SystemEvent = 'signin';

/** A system trigger saved without an event (a hand-edited file) keeps its old meaning: startup. */
export function resolveSystemEvent(event: SystemEvent | undefined): SystemEvent {
  return event ?? 'startup';
}
