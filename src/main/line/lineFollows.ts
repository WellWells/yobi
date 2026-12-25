import { LineFollowManager } from './lineFollowManager';
import { nativeFollow, nativeSync } from './nativeAccountCalls';
import { lineLoginEnded } from './loginEnded';
import { lineReaderSwitched, onLineReaderSwitched } from './readerSwitch';

const FIRST_CHECK_MS = 5_000;
const CHECK_EVERY_MS = 60_000;

let manager: LineFollowManager | null = null;
let log: (line: string) => void = () => undefined;

export function lineFollowManager(): LineFollowManager {
  manager ??= new LineFollowManager({
    core: nativeFollow,
    sync: nativeSync,
    now: () => Date.now(),
    onEnded: (account) => {
      log('[line] LINE ended the sign-in of an account signed in from Yobi; it is no longer followed until it is signed in again');
      lineLoginEnded(account);
    },
    onFailed: (_account, error) => {
      log(`[line] a round of following an account signed in from Yobi failed; it retries by itself: ${error.slice(0, 300)}`);
    },
    onRevived: () => {
      log('[line] an account LINE had signed out was signed in again for a read, a write or a sync; it is followed again');
      lineReaderSwitched();
    },
  });
  return manager;
}

let botWithoutLogins = false;

export function lineLoginsUnlisted(): void {
  botWithoutLogins = true;
}

export async function refreshLineFollows(): Promise<void> {
  const { config } = await import('../config');
  if (!config.lineReaderEnabled) {
    if (manager) await manager.want([]);
    return;
  }
  const { nativeCoreProblem } = await import('./nativeLineCore');
  if (await nativeCoreProblem()) return;
  const { getSharedLineAccounts } = await import('./sharedService');
  const wanted = (await getSharedLineAccounts().listWhole())
    .filter((a) => a.kind === 'native' && !a.signedOut)
    .map((a) => a.id);
  await lineFollowManager().want(wanted);
  if (botWithoutLogins) {
    botWithoutLogins = false;
    lineReaderSwitched();
  }
}

export function startLineFollows(sendLog: (line: string) => void): () => Promise<void> {
  log = sendLog;
  let lastError = '';
  const check = (): void => {
    refreshLineFollows().then(() => {
      lastError = '';
    }, (err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      if (message !== lastError) sendLog(`[line] could not update the follows of accounts signed in from Yobi: ${message}`);
      lastError = message;
    });
  };
  const first = setTimeout(check, FIRST_CHECK_MS);
  const every = setInterval(check, CHECK_EVERY_MS);
  first.unref?.();
  every.unref?.();
  const off = onLineReaderSwitched(check);
  return async () => {
    clearTimeout(first);
    clearInterval(every);
    off();
    await manager?.stopAll().catch(() => undefined);
  };
}
