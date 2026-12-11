import {
  ANALYZE_GRANT_VERSION,
  BOT_PERMISSIONS_VERSION,
  DOWNLOAD_GRANT_VERSION,
  LEGACY_PAIRED_GRANTS,
  normalizeGrantList,
  sortBotGrants,
  upgradeBundledTokens,
} from '../../shared/botPermissions';
import type { BotGrant } from '../../shared/botPermissions';
import type { BotPlatform } from '../../shared/types';

interface BotPermissionsSource {
  platform: BotPlatform;
  raw: unknown;
  rawVersion: unknown;
  pairedIds: readonly string[];
  legacyAdminIds?: readonly string[];
}

interface NormalizedBotPermissions {
  permissions: Record<string, BotGrant[]>;
  permissionsVersion: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function migrateLegacy(source: BotPermissionsSource): Record<string, BotGrant[]> {
  const admins = new Set(source.legacyAdminIds ?? []);
  const permissions: Record<string, BotGrant[]> = {};
  for (const id of source.pairedIds) {
    const grants: BotGrant[] = [...LEGACY_PAIRED_GRANTS, 'analyze'];
    if (source.platform === 'telegram' && admins.has(id)) grants.push('admin');
    permissions[id] = sortBotGrants(grants);
  }
  return permissions;
}

function permissionsVersionOf(rawVersion: unknown): number {
  const version = Number(rawVersion);
  return Number.isFinite(version) && version > 0 ? version : 0;
}

function addDownloadGrant(
  permissions: Record<string, BotGrant[]>,
  pairedIds: readonly string[],
  malformedIds: ReadonlySet<string>,
): void {
  for (const id of pairedIds) {
    if (malformedIds.has(id)) continue;
    permissions[id] = sortBotGrants([...new Set<BotGrant>([...(permissions[id] ?? []), 'download'])]);
  }
}

function addAnalyzeGrant(permissions: Record<string, BotGrant[]>): void {
  for (const [id, grants] of Object.entries(permissions)) {
    if (grants.includes('download')) permissions[id] = sortBotGrants([...new Set<BotGrant>([...grants, 'analyze'])]);
  }
}

export function normalizeBotPermissions(source: BotPermissionsSource): NormalizedBotPermissions {
  const version = permissionsVersionOf(source.rawVersion);
  if (version === 0) {
    return { permissions: migrateLegacy(source), permissionsVersion: BOT_PERMISSIONS_VERSION };
  }
  if (!isPlainObject(source.raw)) {
    if (source.raw !== undefined) {
      console.warn(`[config] ${source.platform}.permissions is not an object; every account is left without grants`);
    }
    return { permissions: {}, permissionsVersion: BOT_PERMISSIONS_VERSION };
  }
  const paired = new Set(source.pairedIds);
  const permissions: Record<string, BotGrant[]> = {};
  const malformedIds = new Set<string>();
  for (const [rawId, rawGrants] of Object.entries(source.raw)) {
    const id = rawId.trim();
    if (!paired.has(id)) continue;
    if (!Array.isArray(rawGrants)) {
      malformedIds.add(id);
      continue;
    }
    const grants = normalizeGrantList(upgradeBundledTokens(rawGrants), source.platform);
    if (grants.length > 0) permissions[id] = grants;
  }
  if (malformedIds.size > 0) {
    console.warn(`[config] ${source.platform}.permissions had an entry that is not a list; that account is left without grants`);
  }
  if (version < DOWNLOAD_GRANT_VERSION) addDownloadGrant(permissions, source.pairedIds, malformedIds);
  if (version < ANALYZE_GRANT_VERSION) addAnalyzeGrant(permissions);
  return { permissions, permissionsVersion: BOT_PERMISSIONS_VERSION };
}

export function telegramAdminMirror(
  permissions: Record<string, readonly BotGrant[]>,
  pairedIds: readonly number[],
): number[] {
  return pairedIds.filter((id) => permissions[String(id)]?.includes('admin') === true);
}

function carryCurrentDownload(
  raw: Record<string, unknown>,
  current: Readonly<Record<string, readonly BotGrant[]>>,
  version: number,
): Record<string, unknown> {
  if (!isPlainObject(raw.permissions)) return { ...raw, permissionsVersion: BOT_PERMISSIONS_VERSION };
  const carried: BotGrant[] = [
    ...(version < DOWNLOAD_GRANT_VERSION ? ['download' as const] : []),
    ...(version < ANALYZE_GRANT_VERSION ? ['analyze' as const] : []),
  ];
  const permissions: Record<string, unknown> = {};
  for (const [rawId, grants] of Object.entries(raw.permissions)) {
    permissions[rawId.trim()] = Array.isArray(grants) ? grants.filter((grant) => !carried.includes(grant as BotGrant)) : grants;
  }
  for (const [id, grants] of Object.entries(current)) {
    const kept = permissions[id];
    const now = carried.filter((grant) => grants.includes(grant));
    if (now.length === 0 || (kept !== undefined && !Array.isArray(kept))) continue;
    permissions[id] = [...(Array.isArray(kept) ? kept : []), ...now];
  }
  return { ...raw, permissions, permissionsVersion: BOT_PERMISSIONS_VERSION };
}

export function carryCurrentGrantsIntoLegacyBackup(
  raw: unknown,
  current: Readonly<Record<string, readonly BotGrant[]>>,
): { value: unknown; carried: boolean } {
  if (!isPlainObject(raw)) return { value: raw, carried: false };
  const version = permissionsVersionOf(raw.permissionsVersion);
  if (version >= BOT_PERMISSIONS_VERSION) return { value: raw, carried: false };
  if (version > 0) return { value: carryCurrentDownload(raw, current, version), carried: false };
  const permissions: Record<string, BotGrant[]> = {};
  for (const [id, grants] of Object.entries(current)) permissions[id] = [...grants];
  return { value: { ...raw, permissions, permissionsVersion: BOT_PERMISSIONS_VERSION }, carried: true };
}
