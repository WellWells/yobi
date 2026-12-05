import { GROUP_CAPABILITIES } from '../../../../../shared/botCapabilities';
import { PUBLIC_DATA_CONNECTOR_IDS } from '../../../../../shared/builtinConnectors';
import {
  CONNECTOR_GRANT_PREFIX, PRESELECTED_GROUP_GRANTS, connectorGrant, isBotGroupGrant, isPrivateGroupGrant, normalizeGroupGrantList,
} from '../../../../../shared/botPermissions';
import type { BotGroupGrant } from '../../../../../shared/botPermissions';
import type { BotAudienceGroup, BotAudienceUser, BotContact, BotReachability, TelegramChannel } from '../../../../../shared/types';
import type { BotConnectorOption } from './botPermissionsView';

type Translate = (key: string) => string;

export interface BotChatRow {
  id: string;
  kind?: 'channel' | 'group';
  title: string;
  username?: string;
  channel?: TelegramChannel;
  group?: BotAudienceGroup;
  unreachable?: Exclude<BotReachability, 'ok'>;
}

export function mergeBotChats(
  groups: readonly BotAudienceGroup[],
  channels: readonly TelegramChannel[],
  contacts: readonly BotContact[] = [],
): BotChatRow[] {
  const byId = new Map(channels.map((channel) => [String(channel.chatId), channel]));
  const reachOf = (id: string, fallback?: BotReachability): BotChatRow['unreachable'] => {
    const reach = contacts.find((entry) => entry.kind === 'chat' && entry.id === id)?.reachability ?? fallback;
    return reach && reach !== 'ok' ? reach : undefined;
  };
  const kindOf = (channel: TelegramChannel | undefined, group: BotAudienceGroup | undefined): BotChatRow['kind'] => {
    if (channel?.chatType === 'channel') return 'channel';
    return group || channel?.chatType ? 'group' : undefined;
  };
  const row = (id: string, channel: TelegramChannel | undefined, group: BotAudienceGroup | undefined): BotChatRow => {
    const unreachable = reachOf(id, group?.reachability);
    const kind = kindOf(channel, group);
    return {
      id,
      ...(kind ? { kind } : {}),
      title: group?.title || channel?.title || '',
      ...(channel?.username ? { username: channel.username } : {}),
      ...(channel ? { channel } : {}),
      ...(group ? { group } : {}),
      ...(unreachable ? { unreachable } : {}),
    };
  };
  const seen = new Set<string>();
  const rows: BotChatRow[] = [];
  for (const channel of channels) {
    if (channel.chatType !== 'channel') continue;
    const id = String(channel.chatId);
    seen.add(id);
    rows.push(row(id, channel, undefined));
  }
  for (const group of groups) {
    if (seen.has(group.id)) continue;
    seen.add(group.id);
    rows.push(row(group.id, byId.get(group.id), group));
  }
  for (const channel of channels) {
    const id = String(channel.chatId);
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push(row(id, channel, undefined));
  }
  return rows;
}

export function joinSentences(first: string, second: string): string {
  if (!second) return first;
  return /[。！？」）]$/.test(first) ? `${first}${second}` : `${first} ${second}`;
}

export function chatName(row: BotChatRow, t: Translate): string {
  if (row.title) return row.title;
  if (row.username) return `@${row.username}`;
  return t('settings.bot.chat.untitled');
}

export function chatDetail(row: BotChatRow, t: Translate): string {
  const parts: string[] = [];
  if (row.username && row.title) parts.push(`@${row.username}`);
  if (row.channel) parts.push(t(row.channel.canPost ? 'settings.telegram.channels.active' : 'settings.telegram.channels.lost'));
  return parts.join(' · ');
}

export interface GroupGrantItem {
  grant: BotGroupGrant;
  label: string;
  description: string;
  shared?: true;
}

export function groupGrantItem(grant: BotGroupGrant, connectors: readonly BotConnectorOption[], t: Translate): GroupGrantItem {
  switch (grant) {
    case 'chat':
      return { grant, label: t('settings.bot.group.grant.chat'), description: t('settings.bot.group.grant.chat.desc') };
    case 'web':
      return { grant, label: t('settings.bot.perm.grant.web'), description: t('settings.bot.group.grant.web.desc') };
    case 'download':
      return { grant, label: t('settings.bot.perm.grant.download'), description: t('settings.bot.perm.grant.download.desc') };
    case 'analyze':
      return { grant, label: t('settings.bot.perm.grant.analyze'), description: t('settings.bot.perm.grant.analyze.desc') };
    default: {
      const id = grant.slice(CONNECTOR_GRANT_PREFIX.length);
      const known = connectors.find((option) => option.id === id);
      const label = known ? known.name : t('settings.bot.perm.grant.missingConnector');
      return isPrivateGroupGrant(grant)
        ? { grant, label, description: t('settings.bot.group.grant.privateConnector.desc'), shared: true }
        : { grant, label, description: t('settings.bot.group.grant.connector.desc') };
    }
  }
}

export function groupGrantChips(grants: readonly BotGroupGrant[], connectors: readonly BotConnectorOption[], t: Translate): GroupGrantItem[] {
  return normalizeGroupGrantList(grants).map((grant) => groupGrantItem(grant, connectors, t));
}

export function groupGrantMenu(grants: readonly BotGroupGrant[], connectors: readonly BotConnectorOption[], t: Translate): GroupGrantItem[] {
  const has = new Set(grants);
  const switchedOn = connectors.map((option) => connectorGrant(option.id)).filter(isBotGroupGrant);
  const candidates: BotGroupGrant[] = [
    ...GROUP_CAPABILITIES,
    ...PUBLIC_DATA_CONNECTOR_IDS.map(connectorGrant).filter((grant) => switchedOn.includes(grant)),
    ...switchedOn.filter(isPrivateGroupGrant),
  ];
  return candidates.filter((grant) => !has.has(grant)).map((grant) => groupGrantItem(grant, connectors, t));
}

export function allowGroupGrants(): BotGroupGrant[] {
  return [...PRESELECTED_GROUP_GRANTS];
}

export function addGroupGrant(grants: readonly BotGroupGrant[], grant: BotGroupGrant): BotGroupGrant[] {
  return normalizeGroupGrantList([...grants, grant]);
}

export function removeGroupGrant(grants: readonly BotGroupGrant[], grant: BotGroupGrant): BotGroupGrant[] {
  return normalizeGroupGrantList(grants.filter((g) => g !== grant));
}

export function requestId(user: BotAudienceUser): string {
  if (!user.requested || user.name === `ID ${user.id}`) return '';
  return `ID ${user.id}`;
}

export function userWhere(user: BotAudienceUser, t: Translate): string {
  return user.where || t('settings.bot.users.private');
}
