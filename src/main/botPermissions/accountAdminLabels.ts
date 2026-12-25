import { ALL_CONNECTORS_GRANT, CONNECTOR_GRANT_PREFIX } from '../../shared/botPermissions';
import type { BotGrant, BotGroupGrant } from '../../shared/botPermissions';
import { connectorTitle } from '../../shared/builtinConnectors';
import { t } from '../i18n';
import type { ManagedAccount } from './accountAdminPlan';

function connectorGrantLabel(grant: string, strings: Record<string, string>): string {
  const id = grant.slice(CONNECTOR_GRANT_PREFIX.length);
  return connectorTitle({ id, name: id }, (key) => t(strings, key));
}

export function accountGrantLabel(grant: BotGrant, strings: Record<string, string>): string {
  if (grant === ALL_CONNECTORS_GRANT) return t(strings, 'telegram.users.grant.allConnectors');
  if (!grant.startsWith(CONNECTOR_GRANT_PREFIX)) return t(strings, `telegram.users.grant.${grant}`);
  return connectorGrantLabel(grant, strings);
}

export function groupGrantLabel(grant: BotGroupGrant, strings: Record<string, string>): string {
  if (!grant.startsWith(CONNECTOR_GRANT_PREFIX)) return t(strings, `telegram.groups.grant.${grant}`);
  return connectorGrantLabel(grant, strings);
}

export function accountListItemKey(account: ManagedAccount): string {
  if (account.state === 'requested') return 'telegram.users.list.requestedItem';
  if (account.owner) return 'telegram.users.list.ownerItem';
  if (account.admin) return 'telegram.users.list.adminItem';
  return 'telegram.users.list.pairedItem';
}

export function accountListMoreLines(plan: { morePaired: number; moreRequests: number }, strings: Record<string, string>): string[] {
  return [
    ...(plan.morePaired > 0 ? [t(strings, 'telegram.users.list.morePaired', { count: String(plan.morePaired) })] : []),
    ...(plan.moreRequests > 0 ? [t(strings, 'telegram.users.list.moreRequests', { count: String(plan.moreRequests) })] : []),
  ];
}
