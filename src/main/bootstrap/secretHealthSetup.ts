import { IPC, SECRET_SCOPE_META } from '../../shared/types';
import { sendLog, sendSecurityNotification, sendToRenderer, setSecretSettingsReveal } from '../helpers';
import { getLangCache, t } from '../i18n';
import { reEncryptSensitiveConfig } from '../config';
import { hasPendingSecretWrites, openSecrets, secretWritesSettled } from '../configEncryption';
import { probeDataKeys, reEncryptDataKeys, storedDataKeys } from '../dataKeyStore';
import { probeAuthRecords, reEncryptAuthRecords, storedAuthRecords } from '../mcp/mcpTokenStore';
import { probeCalendars, reEncryptCalendars } from '../calendar/calendarStore';
import { calendarFile } from '../calendar/calendarFile';
import { checkSecretKey, getSecretHealth, refreshCanary, setSecretHealthListener } from '../secretHealth';
import { getMainWin } from '../windows';

export function initSecretHealthBridge(): void {
  setSecretHealthListener((health) => sendToRenderer(IPC.SECRET_HEALTH_CHANGED, health));
  setSecretSettingsReveal(() => {
    const win = getMainWin();
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    sendToRenderer(IPC.NAVIGATE_SETTINGS);
  });
}

export async function probeStoredSecrets(): Promise<void> {
  await openSecrets([storedAuthRecords(), storedDataKeys(), calendarFile().store]);
  probeAuthRecords();
  probeDataKeys();
  probeCalendars();
}

const QUIT_WAIT_FOR_SECRETS_MS = 3_000;
let quitHeldForSecrets = false;

export function holdQuitForSecretWrites(event: { preventDefault: () => void }, quit: () => void): boolean {
  if (quitHeldForSecrets || !hasPendingSecretWrites()) return false;
  quitHeldForSecrets = true;
  event.preventDefault();
  const limit = new Promise<void>((resolve) => setTimeout(resolve, QUIT_WAIT_FOR_SECRETS_MS));
  void Promise.race([secretWritesSettled(), limit]).finally(quit);
  return true;
}

export async function reportSecretHealth(): Promise<void> {
  const { state, shouldReEncrypt } = await checkSecretKey();

  if (shouldReEncrypt) {
    await Promise.all([reEncryptSensitiveConfig(), reEncryptAuthRecords(), reEncryptDataKeys(), reEncryptCalendars()]);
    await refreshCanary();
    sendLog('🔐 Stored secrets re-encrypted under the OS key provider that replaced the old one');
  }

  const { failures } = getSecretHealth();
  if (failures.length === 0) return;

  const strings = getLangCache();
  const scopes = [...new Set(failures.map((failure) => t(strings, SECRET_SCOPE_META[failure.scope].labelKey)))].join(t(strings, 'common.listSeparator'));
  sendLog(`⚠️ ${failures.length} stored secret(s) could not be decrypted (${scopes}) — they must be re-entered`);
  sendSecurityNotification(
    t(strings, 'secret.notify.title'),
    t(strings, state === 'rotated' ? 'secret.notify.bodyRotated' : 'secret.notify.body', { scopes }),
    { id: 'open-secret-settings', label: t(strings, 'secret.notify.action') },
  );
}
