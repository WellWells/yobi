import type { SystemEvent, SystemOccurrence } from './types';

const LOCK_PLATFORMS: readonly string[] = ['win32', 'darwin'];

const SIGNIN_OCCURRENCES: readonly SystemOccurrence[] = ['startup', 'unlock'];

export function systemEventSupported(event: SystemEvent, platform: string): boolean {
  return event === 'lock' || event === 'unlock' ? LOCK_PLATFORMS.includes(platform) : true;
}

export function systemEventMatches(event: SystemEvent, occurrence: SystemOccurrence): boolean {
  return event === 'signin' ? SIGNIN_OCCURRENCES.includes(occurrence) : event === occurrence;
}

export const NEW_SYSTEM_EVENT: SystemEvent = 'signin';

export function resolveSystemEvent(event: SystemEvent | undefined): SystemEvent {
  return event ?? 'startup';
}
