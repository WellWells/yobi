import { managedToolState, resolveTool } from '../managedTools';

export const OFFICE_CALL_TIMEOUT_MS = 3 * 60_000;

export function officeAvailability(): string | null {
  void resolveTool('officecli').catch(() => undefined);
  const active = managedToolState('officecli').active;
  return active ? `${active.path}|${active.version}` : null;
}
