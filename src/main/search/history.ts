import { loadConversation } from '../chat/conversationStore';
import { measureFor, packReplayPrompt, promptCapFor } from '../chat/conversationContext';
import { getTempChatConversation } from '../tempChat';
import { isByokTargetUrl } from '../../shared/types';
import type { SearchMode } from '../../shared/types';
import { readThreadSummary } from '../../shared/conversationDoc';
import type { ConversationDoc } from '../../shared/conversationDoc';

const HISTORY_BUDGET: Record<SearchMode, number> = { standard: 4_000, quick: 2_000, deep: 4_000 };

const CAP_SHARE = 0.2;

export function historyBudget(targetUrl: string, mode: SearchMode): number {
  const wanted = HISTORY_BUDGET[mode];
  if (isByokTargetUrl(targetUrl)) return wanted;
  const cap = promptCapFor(targetUrl);
  return cap > 0 ? Math.min(wanted, Math.floor(cap * CAP_SHARE)) : wanted;
}

async function conversationDocFor(
  conversationPath: string | undefined,
  tempChat: boolean,
): Promise<ConversationDoc | null> {
  if (tempChat) return getTempChatConversation();
  if (!conversationPath) return null;
  return (await loadConversation(conversationPath))?.doc ?? null;
}

export async function buildSearchHistory(args: {
  conversationPath?: string;
  targetUrl: string;
  mode: SearchMode;
  tempChat?: boolean;
}): Promise<string> {
  const { conversationPath, targetUrl, mode, tempChat = false } = args;
  if (!conversationPath && !tempChat) return '';

  const budget = historyBudget(targetUrl, mode);
  if (budget <= 0) return '';

  const doc = await conversationDocFor(conversationPath, tempChat);
  if (!doc) return '';

  const { summary, rest } = readThreadSummary(doc);
  return packReplayPrompt({
    turns: rest,
    summary,
    newPrompt: '',
    budget,
    measure: measureFor(targetUrl),
  }).history;
}
