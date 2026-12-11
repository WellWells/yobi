import { pathToFileURL } from 'node:url';
import type { Session } from 'electron';
import { PAGE_READER_PARTITIONS } from './downloadGuard';

export const AI_WORKER_PARTITION = 'persist:gemini';

const WORKER_REFUSED: ReadonlySet<string> = new Set([
  'openExternal',
  'media',
  'geolocation',
  'geolocation-approximate',
  'notifications',
  'display-capture',
  'captured-surface-control',
  'midi',
  'midiSysex',
  'hid',
  'serial',
  'usb',
  'nfc',
  'smart-card',
  'fileSystem',
  'local-fonts',
  'idle-detection',
  'window-management',
  'speaker-selection',
  'keyboardLock',
  'web-printing',
  'web-app-installation',
  'payment-handler',
]);

interface PermissionDetails {
  externalURL?: string;
  requestingUrl?: string;
}

export function refusePagePermissions(
  fromPartition: (partition: string) => Session,
  onLog: (message: string) => void,
): void {
  for (const partition of PAGE_READER_PARTITIONS) guard(fromPartition(partition), () => false, onLog);
  guard(fromPartition(AI_WORKER_PARTITION), (permission) => !WORKER_REFUSED.has(permission), onLog);
}

function guard(session: Session, allows: (permission: string) => boolean, onLog: (message: string) => void): void {
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    const granted = allows(permission);
    if (!granted && permission === 'openExternal') {
      const asked = details as PermissionDetails;
      onLog(`[permission-guard] refused opening ${schemeOf(asked.externalURL)} from ${hostOf(asked.requestingUrl || contents?.getURL())}`);
    }
    callback(granted);
  });
  session.setPermissionCheckHandler((_contents, permission) => allows(permission));
}

function schemeOf(url: string | undefined): string {
  try {
    return new URL(url ?? '').protocol;
  } catch {
    return 'an unknown scheme';
  }
}

function hostOf(url: string | undefined): string {
  try {
    return new URL(url ?? '').host || 'a page';
  } catch {
    return 'a page';
  }
}

export function blockNetworkShares(session: Session, appDir: string, onLog: (message: string) => void): void {
  const own = pathToFileURL(appDir).hostname;
  session.webRequest.onBeforeRequest({ urls: ['file://*/*'] }, (details, callback) => {
    const { hostname } = new URL(details.url);
    const cancel = hostname !== '' && hostname !== own;
    if (cancel) onLog(`🛡️ Refused a file on another computer (${hostname})`);
    callback({ cancel });
  });
}
