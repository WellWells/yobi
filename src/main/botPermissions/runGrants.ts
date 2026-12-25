import { NO_BOT_RIGHTS, intersectBotRights } from '../../shared/botPermissions';
import { BUILTIN_YOBI_SERVER_ID } from '../../shared/builtinConnectors';
import type { BotConnectorRights, BotRights } from '../../shared/botPermissions';
import type { AgentRunState } from '../../shared/types';
import { isBotSelfAccount, parseBotChatKey } from '../memory/memoryContext';
import { loadUserMemory } from '../memory/memoryStore';
import { computeBotConnectorChanges, computeBotFlowAdmin, computeBotReadsAnywhere, getBotRights } from './rights';

type BotRunGrants = NonNullable<AgentRunState['botGrants']>;

export async function botChatRights(chatKey: string): Promise<BotRights> {
  const parsed = parseBotChatKey(chatKey);
  if (!parsed) return { ...NO_BOT_RIGHTS };
  return getBotRights(parsed.platform, parsed.userId, parsed.chatId);
}

export async function botChatApprovesConnectorChanges(chatKey: string): Promise<boolean> {
  const parsed = parseBotChatKey(chatKey);
  if (!parsed) return false;
  const state = await loadUserMemory().catch(() => null);
  return computeBotConnectorChanges(state, parsed.platform, parsed.userId, parsed.chatId);
}

export async function botChatReadsAnywhere(chatKey: string): Promise<boolean> {
  const parsed = parseBotChatKey(chatKey);
  if (!parsed) return false;
  const state = await loadUserMemory().catch(() => null);
  return computeBotReadsAnywhere(state, parsed.platform, parsed.userId, parsed.chatId);
}

export async function botChatFlowBuilder(chatKey: string): Promise<{ owner: boolean } | null> {
  const parsed = parseBotChatKey(chatKey);
  if (!parsed) return null;
  const state = await loadUserMemory().catch(() => null);
  if (!computeBotFlowAdmin(state, parsed.platform, parsed.userId, parsed.chatId)) return null;
  return { owner: state !== null && isBotSelfAccount(state, parsed.platform, parsed.userId) };
}

function grantsOf(rights: BotRights): BotRunGrants {
  const { connectors, knowledge } = rights;
  return {
    web: rights.web,
    local: rights.local,
    shell: rights.shell,
    manage: rights.manage,
    connectors: connectors === 'all' || connectors === 'none' ? connectors : [...connectors],
    knowledge: knowledge === 'all' || knowledge === 'none' ? knowledge : [...knowledge],
  };
}

function asRights(grants: BotRunGrants): BotRights {
  return {
    chat: true,
    agent: true,
    admin: true,
    download: true,
    preview: true,
    analyze: true,
    web: grants.web,
    local: grants.local,
    shell: grants.shell === true,
    manage: grants.manage === true,
    connectors: grants.connectors,
    knowledge: grants.knowledge ?? 'none',
  };
}

function legacyGrants(state: AgentRunState): BotRunGrants {
  return {
    web: state.web !== false,
    local: false,
    shell: false,
    manage: false,
    connectors: state.connectors === 'none' ? 'none' : 'all',
    knowledge: 'none',
  };
}

export function botRunConnectorScope(
  grants: { connectors: BotConnectorRights; manage?: boolean } | undefined,
): { allowed?: string[]; denied?: string[] } {
  const connectors = grants?.connectors ?? 'none';
  const manage = grants?.manage === true;
  if (connectors === 'all') return manage ? {} : { denied: [BUILTIN_YOBI_SERVER_ID] };
  const listed = connectors === 'none' ? [] : connectors.filter((id) => id !== BUILTIN_YOBI_SERVER_ID);
  return { allowed: manage ? [...listed, BUILTIN_YOBI_SERVER_ID] : listed };
}

export function applyBotRunGrants(state: AgentRunState, rights: BotRights, resuming: boolean): BotRunGrants {
  const now = grantsOf(rights);
  const saved = state.botGrants ?? (resuming ? legacyGrants(state) : null);
  const next = saved ? grantsOf(intersectBotRights(asRights(saved), asRights(now))) : now;
  state.botGrants = next;
  if (next.connectors === 'none' && !next.manage) state.connectors = 'none';
  if (!next.web) state.web = false;
  return next;
}
