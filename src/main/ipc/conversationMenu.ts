import { ipcMain } from 'electron';
import type { WebContents } from 'electron';
import { IPC } from '../../shared/types';
import { parseConversationMenuTarget } from '../../shared/conversationMenu';
import { detachConversationMenu, setConversationMenuState } from '../conversationMenu';

const watched = new WeakSet<WebContents>();

function detachWhenGone(sender: WebContents | undefined): void {
  if (!sender || typeof sender.once !== 'function' || watched.has(sender)) return;
  watched.add(sender);
  sender.once('destroyed', detachConversationMenu);
}

export function reportConversationMenuTarget(raw: unknown, sender?: WebContents): boolean {
  const open = parseConversationMenuTarget(raw);
  if (open === undefined) return false;
  detachWhenGone(sender);
  setConversationMenuState({ attached: true, open });
  return true;
}

export function registerConversationMenuHandlers(): void {
  ipcMain.handle(IPC.CONVERSATION_MENU_STATE, (event, raw: unknown) => reportConversationMenuTarget(raw, event.sender));
}
