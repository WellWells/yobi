import {
  ALL_CONNECTORS_GRANT,
  CONNECTOR_GRANT_PREFIX,
  builtinCommandGrant,
  connectorGrant,
  grantAllows,
  isDefaultableGrant,
  isGrantAvailableOn,
  isKnowledgeGrant,
  knowledgeGrant,
  KNOWLEDGE_GRANT_PREFIX,
  normalizeGrantList,
  ownerImpliesGrant,
  sortBotGrants,
} from '../../../../../shared/botPermissions';
import type { BotGrant } from '../../../../../shared/botPermissions';
import {
  BUILTIN_CALENDAR_SERVER_ID,
  BUILTIN_CONNECTOR_TITLES,
  BUILTIN_MAIL_SERVER_ID,
  BUILTIN_THUNDERBIRD_SERVER_ID,
} from '../../../../../shared/builtinConnectors';
import { BOT_PLATFORM_NAMES, BUILTIN_LINE_SERVER_ID, SOCKET_BOT_PLATFORMS } from '../../../../../shared/types';
import type {
  BotBuiltinCommandKey,
  BotPlatform,
  LineSettingsSnapshot,
  SocketBotPlatform,
  SocketBotSettingsSnapshot,
  TelegramSettingsSnapshot,
} from '../../../../../shared/types';
import type { UserMemoryBotSelf } from '../../../../../shared/userMemory';
import { lineAccountLabel, telegramAccountLabel } from '../../../utils/botAccountLabel';
import { fillTemplate } from '../../../../../shared/fillTemplate';

type Translate = (key: string) => string;

export interface BotConnectorOption {
  id: string;
  name: string;
}

const BUILTIN_ORDER: readonly string[] = [
  BUILTIN_LINE_SERVER_ID, BUILTIN_THUNDERBIRD_SERVER_ID, BUILTIN_MAIL_SERVER_ID, BUILTIN_CALENDAR_SERVER_ID,
];

export function botConnectorOptions(
  servers: readonly { id: string; name: string }[],
  t: Translate,
): BotConnectorOption[] {
  const builtins = BUILTIN_ORDER
    .filter((id) => servers.some((server) => server.id === id))
    .map((id) => ({ id, name: t(BUILTIN_CONNECTOR_TITLES[id]) }));
  const external = servers
    .filter((server) => !(server.id in BUILTIN_CONNECTOR_TITLES))
    .map((server) => ({ id: server.id, name: server.name || server.id }));
  return [...builtins, ...external];
}

export type GrantGroupKey = 'commands' | 'links' | 'agent' | 'connectors' | 'knowledge' | 'manage';

export type GrantLimit = 'dmOnly' | 'readOnly';

export const GRANT_LIMIT_KEYS: Record<GrantLimit, string> = {
  dmOnly: 'settings.bot.perm.limit.dmOnly',
  readOnly: 'settings.bot.perm.limit.readOnly',
};

export interface GrantItem {
  grant: BotGrant;
  label: string;
  description: string;
  limits: GrantLimit[];
}

export interface GrantMenuItem extends GrantItem {
  checked: boolean;
  covered: boolean;
}

export interface GrantMenuGroup {
  key: GrantGroupKey;
  label: string;
  limits: GrantLimit[];
  items: GrantMenuItem[];
}

function connectorIdOf(grant: BotGrant): string | null {
  if (grant === ALL_CONNECTORS_GRANT || !grant.startsWith(CONNECTOR_GRANT_PREFIX)) return null;
  return grant.slice(CONNECTOR_GRANT_PREFIX.length);
}

export function grantLabel(grant: BotGrant, connectors: readonly BotConnectorOption[], t: Translate, knowledge: readonly BotConnectorOption[] = []): string {
  if (isKnowledgeGrant(grant)) {
    const id = grant.slice(KNOWLEDGE_GRANT_PREFIX.length);
    return knowledge.find((option) => option.id === id)?.name ?? t('settings.bot.perm.grant.missingKnowledge');
  }
  switch (grant) {
    case 'agent': return t('settings.bot.perm.grant.agent');
    case 'web': return t('settings.bot.perm.grant.web');
    case 'download': return t('settings.bot.perm.grant.download');
    case 'preview': return t('settings.bot.perm.grant.preview');
    case 'analyze': return t('settings.bot.perm.grant.analyze');
    case 'local': return t('settings.bot.perm.grant.local');
    case 'shell': return t('settings.bot.perm.grant.shell');
    case 'admin': return t('settings.bot.perm.grant.admin');
    case 'manage': return t('settings.bot.perm.grant.manage');
    case ALL_CONNECTORS_GRANT: return t('settings.bot.perm.grant.allConnectors');
    default: {
      const id = connectorIdOf(grant);
      const known = connectors.find((option) => option.id === id);
      return known ? known.name : t('settings.bot.perm.grant.missingConnector');
    }
  }
}

export function grantDescription(grant: BotGrant, t: Translate): string {
  if (isKnowledgeGrant(grant)) return t('settings.bot.perm.grant.knowledge.desc');
  switch (grant) {
    case 'agent': return t('settings.bot.perm.grant.agent.desc');
    case 'web': return t('settings.bot.perm.grant.web.desc');
    case 'download': return t('settings.bot.perm.grant.download.desc');
    case 'preview': return t('settings.bot.perm.grant.preview.desc');
    case 'analyze': return t('settings.bot.perm.grant.analyze.desc');
    case 'local': return t('settings.bot.perm.grant.local.desc');
    case 'shell': return t('settings.bot.perm.grant.shell.desc');
    case 'admin': return t('settings.bot.perm.grant.admin.desc');
    case 'manage': return t('settings.bot.perm.grant.manage.desc');
    case ALL_CONNECTORS_GRANT: return t('settings.bot.perm.grant.allConnectors.desc');
    default: return t('settings.bot.perm.grant.connector.desc');
  }
}

export function grantLimits(grant: BotGrant): GrantLimit[] {
  if (grant === 'local' || grant === 'shell' || grant === 'manage' || isKnowledgeGrant(grant)) return ['dmOnly'];
  if (grant.startsWith(CONNECTOR_GRANT_PREFIX)) return ['readOnly'];
  return [];
}

export interface GrantViewInput {
  platform: BotPlatform;
  isOwner: boolean;
  connectors: readonly BotConnectorOption[];
  knowledge?: readonly BotConnectorOption[];
  t: Translate;
}

function item(grant: BotGrant, input: GrantViewInput): GrantItem {
  return {
    grant,
    label: grantLabel(grant, input.connectors, input.t, input.knowledge),
    description: grantDescription(grant, input.t),
    limits: grantLimits(grant),
  };
}

function menuItem(grant: BotGrant, input: GrantViewInput): GrantItem {
  const entry = item(grant, input);
  return connectorIdOf(grant) === null && !isKnowledgeGrant(grant) ? entry : { ...entry, description: '' };
}

function sharedLimits(items: readonly GrantItem[]): GrantLimit[] {
  const [first, ...rest] = items;
  return (first?.limits ?? []).filter((limit) => rest.every((entry) => entry.limits.includes(limit)));
}

export function grantChips(grants: readonly BotGrant[], input: GrantViewInput): GrantItem[] {
  return normalizeGrantList(grants, input.platform)
    .filter((grant) => !input.isOwner || !ownerImpliesGrant(grant))
    .map((grant) => item(grant, input));
}

export function grantMenuGroups(grants: readonly BotGrant[], input: GrantViewInput): GrantMenuGroup[] {
  const has = new Set<BotGrant>(grants);
  const groups: GrantMenuGroup[] = [];
  const row = (grant: BotGrant, covered: boolean): GrantMenuItem => ({ ...menuItem(grant, input), checked: covered || has.has(grant), covered });
  const push = (key: GrantGroupKey, labelKey: string, candidates: { grant: BotGrant; covered: boolean }[]): void => {
    const items = candidates
      .filter((candidate) => isGrantAvailableOn(candidate.grant, input.platform))
      .map((candidate) => row(candidate.grant, candidate.covered));
    if (items.length > 0) groups.push({ key, label: input.t(labelKey), limits: sharedLimits(items), items });
  };
  const own = (list: BotGrant[]) => list.map((grant) => ({ grant, covered: false }));
  if (!input.isOwner) {
    push('commands', 'settings.bot.perm.group.commands', own(['web']));
    push('links', 'settings.bot.perm.group.links', own(['download', 'preview', 'analyze']));
    push('agent', 'settings.bot.perm.group.agent', own(['agent', 'local', 'shell']));
    const allConnectors = has.has(ALL_CONNECTORS_GRANT);
    push('connectors', 'settings.bot.perm.group.connectors', [
      { grant: ALL_CONNECTORS_GRANT, covered: false },
      ...input.connectors.map((option) => ({ grant: connectorGrant(option.id), covered: allConnectors })),
    ]);
    const admin = has.has('admin');
    push('knowledge', 'settings.bot.perm.group.knowledge', (input.knowledge ?? []).map((option) => ({ grant: knowledgeGrant(option.id), covered: admin })));
  } else {
    push('links', 'settings.bot.perm.group.links', own(['preview']));
    push('agent', 'settings.bot.perm.group.agent', own(['shell']));
  }
  push('manage', 'settings.bot.perm.group.manage', own(input.isOwner ? ['admin'] : ['admin', 'manage']));
  return groups;
}

export function toggleGrant(grants: readonly BotGrant[], grant: BotGrant, checked: boolean): BotGrant[] {
  return checked ? addGrant(grants, grant) : removeGrant(grants, grant);
}

export function defaultGrantMenuGroups(grants: readonly BotGrant[], input: GrantViewInput): GrantMenuGroup[] {
  return grantMenuGroups(grants, { ...input, isOwner: false })
    .map((group) => {
      const items = group.items.filter((entry) => isDefaultableGrant(entry.grant));
      return { ...group, limits: sharedLimits(items), items };
    })
    .filter((group) => group.items.length > 0);
}

const GRANT_NEEDS: Partial<Record<BotGrant, BotGrant>> = { shell: 'agent', manage: 'agent', preview: 'download' };

function grantNeeds(grant: BotGrant): BotGrant | undefined {
  return isKnowledgeGrant(grant) ? 'agent' : GRANT_NEEDS[grant];
}

export function addGrant(grants: readonly BotGrant[], grant: BotGrant): BotGrant[] {
  const kept = grant === ALL_CONNECTORS_GRANT
    ? grants.filter((existing) => connectorIdOf(existing) === null)
    : grants;
  const needs = grantNeeds(grant);
  const added: BotGrant[] = needs ? [needs, grant] : [grant];
  return sortBotGrants([...new Set<BotGrant>([...kept, ...added])]);
}

export function removeGrant(grants: readonly BotGrant[], grant: BotGrant): BotGrant[] {
  return grants.filter((existing) => existing !== grant && grantNeeds(existing) !== grant);
}

export function sameGrants(a: readonly BotGrant[], b: readonly BotGrant[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = sortBotGrants(a);
  const sortedB = sortBotGrants(b);
  return sortedA.every((grant, index) => grant === sortedB[index]);
}

export function pruneSettledGrants(
  pending: Readonly<Record<string, BotGrant[]>>,
  saved: Readonly<Record<string, BotGrant[]>> | undefined,
): Record<string, BotGrant[]> {
  const settled = Object.keys(pending).filter((userId) => sameGrants(pending[userId], saved?.[userId] ?? []));
  if (settled.length === 0) return pending as Record<string, BotGrant[]>;
  const next = { ...pending };
  for (const userId of settled) delete next[userId];
  return next;
}

export interface BotRosterAccount {
  platform: BotPlatform;
  userId: string;
  label: string;
  isOwner: boolean;
  grants: BotGrant[];
}

export interface BotRoster {
  accounts: BotRosterAccount[];
  enabled: Record<BotPlatform, boolean>;
}

export interface BotRosterInput {
  telegram: TelegramSettingsSnapshot | null | undefined;
  line: LineSettingsSnapshot | null | undefined;
  socket?: Partial<Record<SocketBotPlatform, SocketBotSettingsSnapshot | null | undefined>>;
  botSelf: UserMemoryBotSelf | null | undefined;
  t: Translate;
}

export function buildBotRoster({ telegram, line, socket, botSelf, t }: BotRosterInput): BotRoster {
  const accounts: BotRosterAccount[] = [];
  for (const user of telegram?.pairing.pairedUsers ?? []) {
    const userId = String(user.userId);
    accounts.push({
      platform: 'telegram',
      userId,
      label: telegramAccountLabel(user, t),
      isOwner: botSelf?.telegram?.includes(userId) ?? false,
      grants: normalizeGrantList(telegram?.permissions?.[userId], 'telegram'),
    });
  }
  for (const user of line?.pairing.pairedUsers ?? []) {
    accounts.push({
      platform: 'line',
      userId: user.userId,
      label: lineAccountLabel(user, t),
      isOwner: botSelf?.line?.includes(user.userId) ?? false,
      grants: normalizeGrantList(line?.permissions?.[user.userId], 'line'),
    });
  }
  const enabled: Record<BotPlatform, boolean> = {
    telegram: telegram?.enabled ?? false,
    line: line?.enabled ?? false,
    discord: false,
    slack: false,
    lineSelf: false,
  };
  for (const platform of SOCKET_BOT_PLATFORMS) {
    const snapshot = socket?.[platform];
    if (!snapshot) continue;
    enabled[platform] = snapshot.enabled;
    for (const user of snapshot.pairing.pairedUsers) {
      accounts.push({
        platform,
        userId: user.userId,
        label: lineAccountLabel(user, t),
        isOwner: botSelf?.[platform]?.includes(user.userId) ?? false,
        grants: normalizeGrantList(snapshot.permissions?.[user.userId], platform),
      });
    }
  }
  return { accounts, enabled };
}

export interface WhoCanUse {
  owner: boolean;
  labels: string[];
}

export function whoCanUse(roster: BotRoster, grant: BotGrant): WhoCanUse {
  let owner = false;
  const labels: string[] = [];
  for (const account of roster.accounts) {
    if (!roster.enabled[account.platform] || !isGrantAvailableOn(grant, account.platform)) continue;
    if (account.isOwner && ownerImpliesGrant(grant)) {
      owner = true;
      continue;
    }
    if (grantAllows(account.grants, grant) && !labels.includes(account.label)) labels.push(account.label);
  }
  return { owner, labels };
}

export function whoCanUseBuiltin(roster: BotRoster, key: BotBuiltinCommandKey): WhoCanUse {
  return whoCanUse(roster, builtinCommandGrant(key));
}

export const WHO_MAX_NAMES = 3;

export type WhoCaptionKind = 'command' | 'connector' | 'downloader';

const CAPTION_KEYS: Record<WhoCaptionKind, { list: string; ownerOnly: string; nobody: string }> = {
  command: {
    list: 'settings.bot.perm.who.command',
    ownerOnly: 'settings.bot.perm.who.command.ownerOnly',
    nobody: 'settings.bot.perm.who.command.nobody',
  },
  connector: {
    list: 'settings.bot.perm.who.connector',
    ownerOnly: 'settings.bot.perm.who.connector.ownerOnly',
    nobody: 'settings.bot.perm.who.connector.nobody',
  },
  downloader: {
    list: 'settings.bot.perm.who.downloader',
    ownerOnly: 'settings.bot.perm.who.downloader.ownerOnly',
    nobody: 'settings.bot.perm.who.downloader.nobody',
  },
};

export function whoCanUseText(who: WhoCanUse, kind: WhoCaptionKind, t: Translate): string {
  const keys = CAPTION_KEYS[kind];
  const names = [...(who.owner ? [t('settings.bot.perm.who.owner')] : []), ...who.labels];
  if (names.length === 0) return t(keys.nobody);
  if (who.labels.length === 0) return t(keys.ownerOnly);
  const shown = names.slice(0, WHO_MAX_NAMES).join(t('settings.bot.perm.who.separator'));
  const rest = names.length - WHO_MAX_NAMES;
  const list = rest > 0
    ? fillTemplate(t('settings.bot.perm.who.more'), { names: shown, count: String(rest) })
    : shown;
  return fillTemplate(t(keys.list), { names: list });
}

export function ownerAccountLabels(roster: BotRoster, t: Translate): string[] {
  return roster.accounts
    .filter((account) => account.isOwner)
    .map((account) => fillTemplate(t('settings.bot.perm.ownerAccount'), { name: account.label, platform: BOT_PLATFORM_NAMES[account.platform] }));
}

export function anyBotEnabled(roster: BotRoster): boolean {
  return Object.values(roster.enabled).some(Boolean);
}
