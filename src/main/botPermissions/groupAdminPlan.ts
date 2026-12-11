import { GROUP_CAPABILITIES } from '../../shared/botCapabilities';
import { PUBLIC_DATA_CONNECTOR_IDS } from '../../shared/builtinConnectors';
import { PRESELECTED_GROUP_GRANTS, connectorGrant, isBotGroupGrant, normalizeGroupGrantList } from '../../shared/botPermissions';
import type { BotGroupGrant } from '../../shared/botPermissions';

export const GROUP_GRANT_CANDIDATES: readonly BotGroupGrant[] = [
  ...GROUP_CAPABILITIES,
  ...PUBLIC_DATA_CONNECTOR_IDS.map(connectorGrant),
];

export function groupCardToggles(): Array<{ grant: BotGroupGrant; index: number }> {
  return GROUP_GRANT_CANDIDATES.flatMap((grant, index) => (isBotGroupGrant(grant) ? [{ grant, index }] : []));
}

export interface ManagedGroup {
  id: string;
  title?: string;
  pending: boolean;
  grants: readonly BotGroupGrant[];
}

export type GroupCardAction =
  | { op: 'list' }
  | { op: 'view' | 'allow' | 'revoke'; chatId: string }
  | { op: 'toggle'; chatId: string; index: number };

export interface PlannedGroupChange {
  grants?: BotGroupGrant[] | null;
  done?: string;
  refusal?: string;
}

export function planGroupChange(action: Exclude<GroupCardAction, { op: 'list' }>, group: ManagedGroup): PlannedGroupChange {
  switch (action.op) {
    case 'view':
      return {};
    case 'allow':
      return group.pending ? { grants: [...PRESELECTED_GROUP_GRANTS], done: 'telegram.groups.toast.allowed' } : {};
    case 'revoke':
      return group.pending ? {} : { grants: null, done: 'telegram.groups.toast.revoked' };
    case 'toggle': {
      if (group.pending) return { refusal: 'telegram.groups.toast.pendingFirst' };
      const grant = GROUP_GRANT_CANDIDATES[action.index];
      if (!grant || !isBotGroupGrant(grant)) return {};
      const next = group.grants.includes(grant)
        ? group.grants.filter((g) => g !== grant)
        : [...group.grants, grant];
      return { grants: normalizeGroupGrantList(next), done: 'telegram.groups.toast.saved' };
    }
  }
}
