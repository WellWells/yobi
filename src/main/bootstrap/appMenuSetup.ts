import { IPC } from '../../shared/types';
import type { ConversationMenuCommandEvent } from '../../shared/conversationMenu';
import { installAppMenu } from '../appMenu';
import type { AppMenuDeps } from '../appMenu';
import { onConversationMenuChange } from '../conversationMenu';
import { sendToRenderer, setMainWindow, setSettingsCategoryReveal } from '../helpers';
import { createMainWindow, getMainWin } from '../windows';

function openSettings(category?: string): void {
  const navigate = (): void => {
    if (category) sendToRenderer(IPC.NAVIGATE_SETTINGS, category);
    else sendToRenderer(IPC.NAVIGATE_SETTINGS);
  };
  let win = getMainWin();
  if (!win || win.isDestroyed()) {
    createMainWindow();
    win = getMainWin();
    setMainWindow(win);
    win?.webContents.once('did-finish-load', navigate);
  } else {
    navigate();
  }
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function runConversationCommand(event: ConversationMenuCommandEvent): void {
  const win = getMainWin();
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  sendToRenderer(IPC.CONVERSATION_MENU_COMMAND, event);
}

const deps: AppMenuDeps = {
  onOpenSettings: () => openSettings(),
  onConversationCommand: runConversationCommand,
  onReadingZoom: (command) => sendToRenderer(IPC.READING_ZOOM_COMMAND, command),
};
let rebuildOnConversationChange = false;

export function setupAppMenu(): void {
  installAppMenu(deps);
  setSettingsCategoryReveal((category) => openSettings(category));
  if (rebuildOnConversationChange) return;
  rebuildOnConversationChange = true;
  onConversationMenuChange(() => installAppMenu(deps));
}
