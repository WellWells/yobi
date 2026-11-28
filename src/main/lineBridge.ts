import type { LinePairingSnapshot, LineRuntimeSnapshot, LineSettingsSnapshot } from '../shared/types';
import { config, saveConfig } from './config';
import { grantPairingDefaults } from './botPermissions';
import { maskToken } from './helpers';
import {
  buildLinePairingLink,
  createLinePairingBridge,
  LINE_WEBHOOK_PATH,
  normalizeLinePairingState,
} from './line';
import type { LinePairingUserProfile } from './line';

let _lineRuntimeSnapshot: LineRuntimeSnapshot = {
  status: 'idle',
  webhookPath: LINE_WEBHOOK_PATH,
  updatedAt: new Date().toISOString(),
};

const pairingBridge = createLinePairingBridge(
  () => config.line.pairing,
  (next) => {
    config.line.pairing = next;
    saveConfig({ line: config.line });
  },
  (userId) => grantPairingDefaults('line', userId),
);

export function setLineRuntimeSnapshot(snapshot: LineRuntimeSnapshot): void {
  _lineRuntimeSnapshot = snapshot;
}

export function getLineRuntimeSnapshot(): LineRuntimeSnapshot {
  return _lineRuntimeSnapshot;
}

/** The Messaging API bot's own user id while it runs ('' = stopped or not read yet). */
let _lineBotUserId = '';

export function setLineBotUserId(userId: string): void {
  _lineBotUserId = userId;
}

export function getLineBotUserId(): string {
  return _lineBotUserId;
}

export function isLinePairedUser(userId: string): boolean {
  const id = (userId ?? '').trim();
  if (!id) return false;
  return pairingBridge.isPairedUser(id);
}

export function consumeLinePairingCode(
  code: string,
  user: LinePairingUserProfile,
): { ok: boolean; reason?: string } {
  return pairingBridge.consumePairingCode(code, user);
}

/** Pairs without a code, as `/pair <code>` would; false = already paired, nothing changed. */
export function pairLineUserWithoutCode(user: LinePairingUserProfile): boolean {
  return pairingBridge.pairWithoutCode(user);
}

function buildLinePairingSnapshot(): LinePairingSnapshot {
  const basicId = _lineRuntimeSnapshot.account?.basicId ?? '';
  const { pendingCodes, pairedUsers } = normalizeLinePairingState(config.line.pairing);
  return {
    pendingCodes: pendingCodes.map((pending) => ({
      ...pending,
      deepLink: buildLinePairingLink(basicId, pending.code),
    })),
    pairedUsers,
  };
}

export function buildLineSettingsSnapshot(): LineSettingsSnapshot {
  return {
    enabled: config.line.enabled,
    hasChannelAccessToken: Boolean(config.line.channelAccessToken.trim()),
    channelAccessTokenPreview: maskToken(config.line.channelAccessToken),
    hasChannelSecret: Boolean(config.line.channelSecret.trim()),
    channelSecretPreview: maskToken(config.line.channelSecret),
    port: config.line.port,
    pairing: buildLinePairingSnapshot(),
    permissions: config.line.permissions,
    defaultGrants: config.line.defaultGrants,
    webhookPath: LINE_WEBHOOK_PATH,
    llmDirect: config.line.llmDirect,
    runtime: _lineRuntimeSnapshot,
  };
}
