import { IPC } from '../shared/types';
import type { PendingPairingCode } from '../shared/types';
import { config, saveConfig } from './config';
import { sendLog, sendToRenderer } from './helpers';
import { issueLinePairingCode, normalizeLinePairingState, revokeLinePairingCode, unpairLineUser } from './line';
import { dropBotPermissions } from './botPermissions';
import { getLineRuntimeSnapshot } from './lineBridge';

function announce(): void {
  sendToRenderer(IPC.LINE_RUNTIME, getLineRuntimeSnapshot());
}

export function unpairLineAccount(userId: string): boolean {
  const id = String(userId ?? '').trim();
  if (!id) return false;
  config.line.pairing = unpairLineUser(config.line.pairing, id);
  dropBotPermissions('line', id);
  saveConfig({ line: config.line });
  announce();
  return true;
}

export function issueLineAccountCode(): { code: string; expiresAt: string } {
  const issued = issueLinePairingCode(config.line.pairing);
  config.line.pairing = issued.nextState;
  saveConfig({ line: config.line });
  sendLog(`LINE pairing code generated (expires at ${issued.expiresAt})`);
  announce();
  return { code: issued.code, expiresAt: issued.expiresAt };
}

export function revokeLineAccountCode(code: string): void {
  config.line.pairing = revokeLinePairingCode(config.line.pairing, String(code ?? ''));
  saveConfig({ line: config.line });
  announce();
}

export function validLinePairingCodes(): PendingPairingCode[] {
  const pruned = normalizeLinePairingState(config.line.pairing);
  if (pruned.pendingCodes.length !== config.line.pairing.pendingCodes.length) {
    config.line.pairing = pruned;
    saveConfig({ line: config.line });
  }
  return pruned.pendingCodes;
}
