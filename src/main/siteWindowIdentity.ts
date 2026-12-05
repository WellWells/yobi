import type { WebContents } from 'electron';
import { applyChromeIdentity, readNativeUaData, systemAcceptLanguages } from './chromeIdentity';
import { getMainWindow, sendLog } from './helpers';
import { CLEAN_UA } from './userAgent';

export async function prepareSiteWindow(contents: WebContents, label: string): Promise<void> {
  try {
    const applied = await applyChromeIdentity(contents, {
      userAgent: CLEAN_UA,
      acceptLanguages: systemAcceptLanguages(),
      native: await readNativeUaData(getMainWindow()?.webContents),
    });
    if (!applied) sendLog(`⚠️ ${label} window: Chrome's brands could not be set (this machine's values unread)`);
  } catch (err) {
    sendLog(`⚠️ ${label} window: Chrome identity failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
