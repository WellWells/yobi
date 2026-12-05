import type { WebContents } from 'electron';
import { sendLog } from '../helpers';

const CONVERSATION_ID_RE = /^\/c\/([0-9a-f-]{36})(?:\/|$)/i;

export function chatgptConversationId(threadUrl: string | null | undefined): string | null {
  if (!threadUrl) return null;
  try {
    const url = new URL(threadUrl);
    if (url.hostname !== 'chatgpt.com') return null;
    return CONVERSATION_ID_RE.exec(url.pathname)?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function buildChatgptDeleteScript(conversationId: string): string {
  return `
(async function chatgptDeleteConversation(id) {
  try {
    var session = await (await fetch('/api/auth/session', { credentials: 'include' })).json();
    var token = session && session.accessToken;
    if (!token) return { ok: false, status: 'no session' };
    var res = await fetch('/backend-api/conversation/' + encodeURIComponent(id), {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_visible: false })
    });
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, status: String((e && e.message) || e) };
  }
})(${JSON.stringify(conversationId)})`;
}

export async function discardChatgptConversation(wc: WebContents, threadUrl: string | null): Promise<boolean> {
  const id = chatgptConversationId(threadUrl);
  if (!id) {
    sendLog('⚠️ [ChatGPT] No conversation to delete after the picture (the address had no conversation id)');
    return false;
  }
  if (wc.isDestroyed() || !wc.getURL().startsWith('https://chatgpt.com/')) {
    sendLog('⚠️ [ChatGPT] Conversation not deleted: the worker has left chatgpt.com');
    return false;
  }
  const result = await wc.executeJavaScript(buildChatgptDeleteScript(id), true).catch(() => null) as
    | { ok?: unknown; status?: unknown }
    | null;
  if (result?.ok === true) {
    sendLog('🗑️ [ChatGPT] Deleted the conversation the picture was drawn in');
    return true;
  }
  sendLog(`⚠️ [ChatGPT] Conversation not deleted (${String(result?.status ?? 'no answer')}) — it stays in ChatGPT's history`);
  return false;
}
