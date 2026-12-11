import { botConversationHasOthersText } from '../botConversations';
import { PUBLIC_DATA_CONNECTOR_IDS, bundledConnectorIds } from '../../shared/builtinConnectors';
import { connectorCapability } from '../../shared/botCapabilities';
import { intersectBotRights } from '../../shared/botPermissions';
import type { BotRights } from '../../shared/botPermissions';
import type { AgentRunState } from '../../shared/types';
import { parseBotChatKey } from '../memory/memoryContext';

type RunChat = Pick<AgentRunState, 'replyTo' | 'recentChat'>;

export function carriesOthersText(chatKey: string, chat: RunChat): boolean {
  if (parseBotChatKey(chatKey)?.platform !== 'lineSelf') return false;
  const reply = chat.replyTo;
  if (reply && typeof reply === 'object' && reply.asker !== true) return true;
  return Array.isArray(chat.recentChat) && chat.recentChat.some((line) => line?.asker !== true);
}

export async function runCarriesOthersText(chatKey: string, chat: RunChat, conversationPath: string | null | undefined): Promise<boolean> {
  if (parseBotChatKey(chatKey)?.platform !== 'lineSelf') return false;
  return carriesOthersText(chatKey, chat) || botConversationHasOthersText(chatKey, conversationPath);
}

function groupCeiling(): BotRights {
  const connectors = [...new Set([
    ...PUBLIC_DATA_CONNECTOR_IDS.filter((id) => connectorCapability(id).inGroups),
    ...(['chat', 'web', 'agent'] as const).flatMap(bundledConnectorIds),
  ])];
  return {
    chat: true,
    agent: true,
    web: true,
    download: true,
    preview: true,
    analyze: true,
    local: false,
    shell: false,
    admin: false,
    manage: false,
    connectors: connectors.length > 0 ? connectors : 'none',
    knowledge: 'none',
  };
}

export function othersTextRights(rights: BotRights, othersText: boolean): BotRights {
  if (!othersText) return rights;
  const narrowed = intersectBotRights(rights, groupCeiling());
  return Array.isArray(narrowed.connectors) && narrowed.connectors.length === 0 ? { ...narrowed, connectors: 'none' } : narrowed;
}

export function othersTextApprovals<A extends { connectorChanges: boolean; flows: object | null; readAnywhere?: boolean }>(approvals: A, othersText: boolean): A {
  if (!othersText) return approvals;
  return { ...approvals, connectorChanges: false, flows: null, ...('readAnywhere' in approvals ? { readAnywhere: false } : {}) };
}
