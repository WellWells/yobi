import { PUBLIC_DATA_CONNECTOR_IDS, readsAnyPage } from './builtinConnectors';

export type BotCapabilityKey = 'chat' | 'web' | 'download' | 'preview' | 'analyze' | 'agent' | 'local' | 'shell' | 'admin' | 'manage' | 'connectors';

export interface BotCapability {
  owner: boolean;
  paired: boolean;
  inGroups: boolean;
  groupGrantable: boolean;
  groupPreselected: boolean;
}

export const BOT_CAPABILITIES: Readonly<Record<BotCapabilityKey, BotCapability>> = {
  chat: { owner: true, paired: true, inGroups: true, groupGrantable: true, groupPreselected: true },
  web: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
  download: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
  preview: { owner: false, paired: false, inGroups: true, groupGrantable: false, groupPreselected: false },
  analyze: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
  agent: { owner: true, paired: false, inGroups: true, groupGrantable: false, groupPreselected: false },
  local: { owner: true, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  shell: { owner: false, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  admin: { owner: false, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  manage: { owner: true, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  connectors: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
};

const PUBLIC_DATA_CONNECTOR: BotCapability = { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: true };

const ANY_PAGE_CONNECTOR: BotCapability = { ...PUBLIC_DATA_CONNECTOR, groupPreselected: false };

export function connectorCapability(serverId: string): BotCapability {
  if (!PUBLIC_DATA_CONNECTOR_IDS.includes(serverId)) return BOT_CAPABILITIES.connectors;
  return readsAnyPage(serverId) ? ANY_PAGE_CONNECTOR : PUBLIC_DATA_CONNECTOR;
}

export type BotGroupCapability = 'chat' | 'web' | 'download' | 'analyze';
export const GROUP_CAPABILITIES: readonly BotGroupCapability[] = ['chat', 'web', 'download', 'analyze'];
