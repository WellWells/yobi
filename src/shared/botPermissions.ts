import { BOT_CAPABILITIES, GROUP_CAPABILITIES, connectorCapability } from './botCapabilities';
import type { BotCapability, BotCapabilityKey, BotGroupCapability } from './botCapabilities';
import { BUILTIN_YOBI_SERVER_ID, PUBLIC_DATA_CONNECTOR_IDS, botBundleOf, bundledConnectorIds } from './builtinConnectors';
import type { BotBundle } from './builtinConnectors';
import { KB_ID_PATTERN } from './knowledgeBase';
import type { BotBuiltinCommandKey, BotPlatform } from './types';

export const BOT_PERMISSIONS_VERSION = 4;

export const DOWNLOAD_GRANT_VERSION = 2;

export const ANALYZE_GRANT_VERSION = 3;


export const CONNECTOR_GRANT_PREFIX = 'connector:';
export const ALL_CONNECTORS_GRANT = 'connector:*';

export const BOT_CAPABILITY_GRANTS = ['agent', 'web', 'download', 'preview', 'analyze', 'local', 'shell', 'admin', 'manage'] as const;
export type BotCapabilityGrant = typeof BOT_CAPABILITY_GRANTS[number];
export type BotConnectorGrant = `connector:${string}`;
export type BotKnowledgeGrant = `kb:${string}`;
export type BotGrant = BotCapabilityGrant | BotConnectorGrant | BotKnowledgeGrant;

export const KNOWLEDGE_GRANT_PREFIX = 'kb:';

export function knowledgeGrant(kbId: string): BotKnowledgeGrant {
  return `${KNOWLEDGE_GRANT_PREFIX}${kbId}`;
}

export function isKnowledgeGrant(grant: string): grant is BotKnowledgeGrant {
  return grant.startsWith(KNOWLEDGE_GRANT_PREFIX) && KB_ID_PATTERN.test(grant.slice(KNOWLEDGE_GRANT_PREFIX.length));
}

export function knowledgeGrantIds(grants: readonly string[]): string[] {
  return [...new Set(grants.filter(isKnowledgeGrant).map((grant) => grant.slice(KNOWLEDGE_GRANT_PREFIX.length)))];
}

export const EXPLICIT_GRANTS: readonly BotGrant[] = ['shell', 'admin'] as const;

export function isExplicitGrant(grant: BotGrant): boolean {
  return EXPLICIT_GRANTS.includes(grant);
}

export const LEGACY_PAIRED_GRANTS: readonly BotGrant[] = ['agent', 'web', 'download', 'local'] as const;

const CONNECTOR_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export type BotConnectorRights = 'all' | 'none' | readonly string[];

export interface BotRights {
  chat: boolean;
  agent: boolean;
  web: boolean;
  download: boolean;
  preview: boolean;
  analyze: boolean;
  local: boolean;
  shell: boolean;
  admin: boolean;
  manage: boolean;
  connectors: BotConnectorRights;
  knowledge: BotConnectorRights;
}

export interface BotRightsInput {
  platform: BotPlatform;
  isOwner: boolean;
  isPrivate: boolean;
  grants: readonly string[];
}

export const NO_BOT_RIGHTS: BotRights = Object.freeze({
  chat: false,
  agent: false,
  web: false,
  download: false,
  preview: false,
  analyze: false,
  local: false,
  shell: false,
  admin: false,
  manage: false,
  connectors: 'none',
  knowledge: 'none',
}) as BotRights;

export function connectorGrant(serverId: string): BotConnectorGrant {
  return `${CONNECTOR_GRANT_PREFIX}${serverId}`;
}

export function isBotGrant(value: unknown): value is BotGrant {
  if (typeof value !== 'string') return false;
  if ((BOT_CAPABILITY_GRANTS as readonly string[]).includes(value)) return true;
  if (value === ALL_CONNECTORS_GRANT) return true;
  if (isKnowledgeGrant(value)) return true;
  if (!value.startsWith(CONNECTOR_GRANT_PREFIX)) return false;
  const id = value.slice(CONNECTOR_GRANT_PREFIX.length);
  return id !== BUILTIN_YOBI_SERVER_ID && botBundleOf(id) === undefined && CONNECTOR_ID_PATTERN.test(id);
}

export const ADMIN_PLATFORMS: readonly BotPlatform[] = ['telegram', 'line', 'lineSelf'] as const;

export function isGrantAvailableOn(grant: BotGrant, platform: BotPlatform): boolean {
  return grant !== 'admin' || ADMIN_PLATFORMS.includes(platform);
}

function grantRank(grant: BotGrant): number {
  switch (grant) {
    case 'agent': return 0;
    case 'web': return 1;
    case 'download': return 2;
    case 'preview': return 3;
    case 'analyze': return 4;
    case 'local': return 5;
    case 'shell': return 6;
    case ALL_CONNECTORS_GRANT: return 7;
    case 'admin': return 10;
    case 'manage': return 11;
    default: return isKnowledgeGrant(grant) ? 9 : 8;
  }
}

export function sortBotGrants(grants: readonly BotGrant[]): BotGrant[] {
  return [...grants].sort((a, b) => grantRank(a) - grantRank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

export function normalizeGrantList(raw: unknown, platform: BotPlatform): BotGrant[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<BotGrant>();
  for (const value of raw) {
    const token = typeof value === 'string' ? value.trim() : value;
    if (!isBotGrant(token) || !isGrantAvailableOn(token, platform)) continue;
    seen.add(token);
  }
  return sortBotGrants([...seen]);
}

export function isAdminGrantable(grant: BotGrant): boolean {
  if (grant === 'agent' || grant === 'web' || grant === 'download' || grant === 'preview' || grant === 'analyze') return true;
  return grant.startsWith(CONNECTOR_GRANT_PREFIX) && PUBLIC_DATA_CONNECTOR_IDS.includes(grant.slice(CONNECTOR_GRANT_PREFIX.length));
}

export function isDefaultableGrant(grant: BotGrant): boolean {
  return isAdminGrantable(grant);
}

export function normalizeDefaultGrantList(raw: unknown, platform: BotPlatform): BotGrant[] {
  return normalizeGrantList(Array.isArray(raw) ? upgradeBundledTokens(raw) : raw, platform).filter(isDefaultableGrant);
}

export function connectorGrantIds(grants: readonly string[]): string[] {
  const ids: string[] = [];
  for (const grant of grants) {
    if (grant === ALL_CONNECTORS_GRANT || !(isBotGrant(grant) || isBotGroupGrant(grant)) || !grant.startsWith(CONNECTOR_GRANT_PREFIX)) continue;
    const id = grant.slice(CONNECTOR_GRANT_PREFIX.length);
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

export function grantAllows(grants: readonly string[], capability: BotGrant): boolean {
  if (grants.includes(capability)) return true;
  return capability.startsWith(CONNECTOR_GRANT_PREFIX) && grants.includes(ALL_CONNECTORS_GRANT);
}

const GRANT_ROWS: Readonly<Record<BotCapabilityGrant, BotCapability>> = BOT_CAPABILITIES;

export function ownerImpliesGrant(grant: BotGrant): boolean {
  return (BOT_CAPABILITY_GRANTS as readonly string[]).includes(grant) ? GRANT_ROWS[grant as BotCapabilityGrant].owner : true;
}

export function resolveBotRights(input: BotRightsInput): BotRights {
  const grants = input.grants.filter(isBotGrant);
  const isGrant = (key: BotCapabilityKey): key is BotCapabilityGrant => (BOT_CAPABILITY_GRANTS as readonly string[]).includes(key);
  const has = (key: BotCapabilityKey): boolean => {
    const row = isGrant(key) ? GRANT_ROWS[key] : BOT_CAPABILITIES[key];
    const given = (input.isOwner && row.owner) || row.paired || (isGrant(key) && grants.includes(key));
    return given && (input.isPrivate || row.inGroups);
  };
  let knowledge: BotConnectorRights = 'none';
  if (input.isPrivate && has('agent')) {
    const named = knowledgeGrantIds(grants);
    if (input.isOwner || (isGrantAvailableOn('admin', input.platform) && has('admin'))) knowledge = 'all';
    else if (named.length > 0) knowledge = named;
  }
  const allConnectors = input.isOwner || grants.includes(ALL_CONNECTORS_GRANT);
  const named = connectorGrantIds(grants);
  let connectors: BotConnectorRights = 'none';
  if (input.isPrivate || BOT_CAPABILITIES.connectors.inGroups) {
    if (allConnectors) connectors = 'all';
    else if (named.length > 0) connectors = named;
  } else {
    const ids = PUBLIC_DATA_CONNECTOR_IDS.filter((id) => connectorCapability(id).inGroups && (allConnectors || named.includes(id)));
    if (ids.length > 0) connectors = ids;
  }
  connectors = withBundledConnectors(connectors, (['chat', 'web', 'agent', 'download'] as const).filter((key) => has(key)));
  return {
    chat: has('chat'),
    agent: has('agent'),
    web: has('web'),
    download: has('download'),
    preview: has('preview'),
    analyze: has('analyze'),
    local: has('local'),
    shell: has('shell') && has('agent'),
    admin: isGrantAvailableOn('admin', input.platform) && has('admin'),
    manage: has('manage') && has('agent'),
    connectors,
    knowledge,
  };
}

export type BotGroupGrant = BotGroupCapability | BotConnectorGrant;

export function isBotGroupGrant(value: unknown): value is BotGroupGrant {
  if (typeof value !== 'string') return false;
  if ((GROUP_CAPABILITIES as readonly string[]).includes(value)) return true;
  if (!value.startsWith(CONNECTOR_GRANT_PREFIX) || value === ALL_CONNECTORS_GRANT) return false;
  const id = value.slice(CONNECTOR_GRANT_PREFIX.length);
  const bundle = botBundleOf(id);
  if (bundle !== undefined && bundle !== 'download') return false;
  return id !== BUILTIN_YOBI_SERVER_ID && CONNECTOR_ID_PATTERN.test(id) && connectorCapability(id).groupGrantable;
}

export function isPrivateGroupGrant(grant: BotGroupGrant): boolean {
  return grant.startsWith(CONNECTOR_GRANT_PREFIX) && !PUBLIC_DATA_CONNECTOR_IDS.includes(grant.slice(CONNECTOR_GRANT_PREFIX.length));
}

export function normalizeGroupGrantList(raw: unknown): BotGroupGrant[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<BotGroupGrant>();
  for (const value of upgradeBundledTokens(raw, true)) {
    const token = typeof value === 'string' ? value.trim() : value;
    if (isBotGroupGrant(token)) seen.add(token);
  }
  const capabilities = GROUP_CAPABILITIES.filter((key) => seen.has(key));
  const connectors = [...seen].filter((grant) => grant.startsWith(CONNECTOR_GRANT_PREFIX)).sort();
  return [...capabilities, ...connectors];
}

export const PRESELECTED_GROUP_GRANTS: readonly BotGroupGrant[] = Object.freeze([
  ...GROUP_CAPABILITIES.filter((key) => BOT_CAPABILITIES[key].groupPreselected),
  ...PUBLIC_DATA_CONNECTOR_IDS.map(connectorGrant).filter((grant) => isBotGroupGrant(grant) && connectorCapability(grant.slice(CONNECTOR_GRANT_PREFIX.length)).groupPreselected),
]);

export function normalizeGroupPermissions(raw: unknown): Record<string, BotGroupGrant[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, BotGroupGrant[]> = {};
  for (const [chatId, grants] of Object.entries(raw as Record<string, unknown>)) {
    const id = chatId.trim();
    if (!isBotChatId(id) || !Array.isArray(grants)) continue;
    out[id] = normalizeGroupGrantList(grants);
  }
  return out;
}

const MAX_BLOCKED_USERS = 5_000;

export function normalizeBlockedUsers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const value of raw) {
    const id = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
    if (id && CONNECTOR_ID_PATTERN.test(id)) out.add(id);
  }
  return [...out].slice(-MAX_BLOCKED_USERS);
}

export function groupGrantsOf(map: Readonly<Record<string, readonly string[]>> | undefined, chatId: string): BotGroupGrant[] | null {
  const stored = map?.[String(chatId).trim()];
  return stored === undefined ? null : normalizeGroupGrantList(stored);
}

export function botGroupsNeedApproval(platform: BotPlatform): boolean {
  return platform !== 'lineSelf';
}

export function botGroupGrantsOf(
  platform: BotPlatform,
  map: Readonly<Record<string, readonly string[]>> | undefined,
  chatId: string,
): BotGroupGrant[] | null {
  return groupGrantsOf(map, chatId) ?? (botGroupsNeedApproval(platform) ? null : []);
}

export function isGroupPending(map: Readonly<Record<string, readonly string[]>> | undefined, chatId: string): boolean {
  return groupGrantsOf(map, chatId) === null;
}

export function withBundledConnectors(connectors: BotConnectorRights, bundles: readonly BotBundle[]): BotConnectorRights {
  if (connectors === 'all') return 'all';
  const ids = [...new Set([...(connectors === 'none' ? [] : connectors), ...bundles.flatMap(bundledConnectorIds)])];
  return ids.length > 0 ? ids : 'none';
}

export function upgradeBundledTokens(raw: readonly unknown[], forGroup = false): unknown[] {
  const added = new Set<string>();
  const kept = raw.filter((value) => {
    if (typeof value !== 'string' || !value.trim().startsWith(CONNECTOR_GRANT_PREFIX)) return true;
    const bundle = botBundleOf(value.trim().slice(CONNECTOR_GRANT_PREFIX.length));
    if (bundle === undefined || (forGroup && bundle === 'download')) return true;
    if (bundle === 'web' || bundle === 'download') added.add(bundle);
    return false;
  });
  return [...kept, ...added];
}

export function resolveGroupRights(grants: readonly string[]): BotRights {
  const list = normalizeGroupGrantList(grants);
  const named = connectorGrantIds(list);
  const bundled = withBundledConnectors(named.length > 0 ? named : 'none', (['chat', 'web'] as const).filter((key) => list.includes(key)));
  return {
    ...NO_BOT_RIGHTS,
    chat: list.includes('chat'),
    web: list.includes('web'),
    download: list.includes('download'),
    analyze: list.includes('analyze'),
    connectors: bundled,
  };
}

function unionConnectors(a: BotConnectorRights, b: BotConnectorRights): BotConnectorRights {
  if (a === 'all' || b === 'all') return 'all';
  if (a === 'none') return b === 'none' ? 'none' : [...b];
  if (b === 'none') return [...a];
  return [...new Set([...a, ...b])];
}

export function unionBotRights(a: BotRights, b: BotRights): BotRights {
  return {
    chat: a.chat || b.chat,
    agent: a.agent || b.agent,
    web: a.web || b.web,
    download: a.download || b.download,
    preview: a.preview || b.preview,
    analyze: a.analyze || b.analyze,
    local: a.local || b.local,
    shell: a.shell || b.shell,
    admin: a.admin || b.admin,
    manage: a.manage || b.manage,
    connectors: unionConnectors(a.connectors, b.connectors),
    knowledge: unionConnectors(a.knowledge, b.knowledge),
  };
}

export function builtinCommandGrant(_key: BotBuiltinCommandKey): 'web' {
  return 'web';
}

export function rightsAllowBuiltin(rights: BotRights, key: BotBuiltinCommandKey): boolean {
  return rights[builtinCommandGrant(key)];
}

function intersectConnectors(a: BotConnectorRights, b: BotConnectorRights): BotConnectorRights {
  if (a === 'none' || b === 'none') return 'none';
  if (a === 'all') return b === 'all' ? 'all' : [...b];
  if (b === 'all') return [...a];
  const both = a.filter((id) => b.includes(id));
  return both.length > 0 ? both : 'none';
}

export function intersectBotRights(a: BotRights, b: BotRights): BotRights {
  return {
    chat: a.chat && b.chat,
    agent: a.agent && b.agent,
    web: a.web && b.web,
    download: a.download && b.download,
    preview: a.preview && b.preview,
    analyze: a.analyze && b.analyze,
    local: a.local && b.local,
    shell: a.shell && b.shell,
    admin: a.admin && b.admin,
    manage: a.manage && b.manage,
    connectors: intersectConnectors(a.connectors, b.connectors),
    knowledge: intersectConnectors(a.knowledge, b.knowledge),
  };
}

export interface BotSetPermissionsRequest {
  platform: BotPlatform;
  userId: string;
  grants: BotGrant[];
}

export type BotSetPermissionsFailure = 'invalidRequest' | 'notPaired' | 'invalidGrant' | 'adminUnavailable';

export interface BotSetDefaultGrantsRequest {
  platform: BotPlatform;
  grants: BotGrant[];
}

export type BotSetDefaultGrantsFailure = 'invalidRequest' | 'invalidGrant' | 'explicitGrant' | 'ownerOnlyGrant';

export type BotSetDefaultGrantsResult =
  | { ok: true; grants: BotGrant[] }
  | { ok: false; reason: BotSetDefaultGrantsFailure };

export interface BotSetGroupPermissionsRequest {
  platform: BotPlatform;
  chatId: string;
  grants: BotGroupGrant[] | null;
}

export type BotSetGroupPermissionsResult =
  | { ok: true; grants: BotGroupGrant[]; pending: boolean }
  | { ok: false; reason: 'invalidRequest' | 'invalidGrant' };

export interface BotSetBlockedRequest {
  platform: BotPlatform;
  userId: string;
  blocked: boolean;
}

export type BotSetBlockedResult =
  | { ok: true; blocked: boolean }
  | { ok: false; reason: 'invalidRequest' | 'paired' };

export interface BotApprovePairingRequest {
  platform: BotPlatform;
  userId: string;
}

export type BotApprovePairingResult =
  | { ok: true; newlyPaired: boolean }
  | { ok: false; reason: 'invalidRequest' | 'noRequest' | 'blocked' | 'unavailable' };

export function isBotChatId(value: string): boolean {
  return CONNECTOR_ID_PATTERN.test(value.replace(/^-/u, ''));
}

export type BotSetPermissionsResult =
  | { ok: true; grants: BotGrant[] }
  | { ok: false; reason: BotSetPermissionsFailure };
