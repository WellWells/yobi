import { BUILTIN_YOBI_SERVER_ID, readsAnyPage } from '../shared/builtinConnectors';
import { matchConnectorKeywords } from '../shared/connectorKeywords';
import { pageAnalyzeLink } from '../shared/pageAnalyzeLine';
import { placeLineOf } from '../shared/placeLine';
import type { KeywordCandidate } from '../shared/connectorKeywords';
import { reachableOnSend } from '../shared/mcpConnectOnUse';
import type { BotConnectorRights } from '../shared/botPermissions';
import type { McpServerView } from '../shared/types';
import { loadConversation, mergeConversationThread } from './chat/conversationStore';
import { sendLog } from './helpers';
import { getMcpRegistry } from './mcp';

export interface BotConnectorDisclosure {
  ids: string[];
  remember: string[] | null;
  named: string[];
  withheld: string[];
}

export function withheldBotConnectors(text: string, views: readonly McpServerView[], rights: BotConnectorRights): string[] {
  if (rights === 'all' || isLinkButtonLine(text)) return [];
  const candidates = views
    .filter((view) => view.agentEnabled !== false && !granted(rights, view.id))
    .filter((view) => view.id !== BUILTIN_YOBI_SERVER_ID && !readsAnyPage(view.id))
    .map((view) => ({ id: view.id, name: view.name, url: view.url, connected: true }));
  const named = new Set(matchConnectorKeywords(text, candidates));
  return candidates.filter((candidate) => named.has(candidate.id)).map((candidate) => candidate.name);
}

function isLinkButtonLine(text: string): boolean {
  return pageAnalyzeLink(text) !== null || Boolean(placeLineOf(text)?.action);
}

function granted(rights: BotConnectorRights, id: string): boolean {
  return rights === 'all' || (rights !== 'none' && rights.includes(id));
}

export function botKeywordCandidates(views: readonly McpServerView[], rights: BotConnectorRights): KeywordCandidate[] {
  return views
    .filter((view) => view.agentEnabled !== false && granted(rights, view.id))
    .map((view) => ({ id: view.id, name: view.name, url: view.url, connected: reachableOnSend(view) }));
}

export function pickBotConnectors(
  text: string,
  kept: readonly string[],
  candidates: readonly KeywordCandidate[],
): Omit<BotConnectorDisclosure, 'withheld'> {
  const named = isLinkButtonLine(text) ? [] : matchConnectorKeywords(text, candidates);
  const reachable = new Set(candidates.filter((candidate) => candidate.connected).map((candidate) => candidate.id));
  const ids = [...new Set([...kept.filter((id) => reachable.has(id)), ...named])];
  const added = named.filter((id) => !kept.includes(id) && !readsAnyPage(id));
  return { ids, remember: added.length > 0 ? [...kept, ...added] : null, named };
}

export async function discloseBotConnectors(
  text: string,
  conversationPath: string | undefined,
  rights: BotConnectorRights,
): Promise<BotConnectorDisclosure> {
  const registry = getMcpRegistry();
  if (!registry) return { ids: [], remember: null, named: [], withheld: [] };
  const views = registry.listServers();
  const withheld = withheldBotConnectors(text, views, rights);
  if (rights === 'none') return { ids: [], remember: null, named: [], withheld };
  const kept = conversationPath ? (await loadConversation(conversationPath))?.doc.thread?.mcp ?? [] : [];
  return { ...pickBotConnectors(text, kept, botKeywordCandidates(views, rights)), withheld };
}

export async function rememberBotConnectors(filePath: string, ids: readonly string[]): Promise<void> {
  try {
    await mergeConversationThread(filePath, { mcp: [...ids] });
  } catch (err: unknown) {
    sendLog(`⚠️ [Bot] could not remember the conversation's connectors (${err instanceof Error ? err.message : String(err)})`);
  }
}
