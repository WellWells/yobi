import { app, Menu } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import type { ConversationMenuCommandEvent } from '../shared/conversationMenu';
import type { ReadingZoomCommand } from '../shared/types';
import { buildConversationMenuItems, getConversationMenuState } from './conversationMenu';
import type { ConversationMenuState } from './conversationMenu';
import { getLangCache, t } from './i18n';

export interface AppMenuDeps {
  onOpenSettings: () => void;
  onConversationCommand?: (event: ConversationMenuCommandEvent) => void;
  onReadingZoom?: (command: ReadingZoomCommand) => void;
}

const NO_CONVERSATION: ConversationMenuState = { attached: false, open: null };

const SEPARATOR: MenuItemConstructorOptions = { type: 'separator' };

export function buildMacMenuTemplate(
  strings: Record<string, string>,
  deps: AppMenuDeps,
  isPackaged: boolean,
  conversation: ConversationMenuState = NO_CONVERSATION,
): MenuItemConstructorOptions[] {
  const label = (key: string): string => t(strings, key);
  const conversationItems = buildConversationMenuItems({
    label,
    state: conversation,
    run: (command, folder) => deps.onConversationCommand?.({
      command,
      path: command === 'new' ? null : conversation.open?.path ?? null,
      ...(folder === undefined ? {} : { folder }),
    }),
  });
  const developerItems: MenuItemConstructorOptions[] = isPackaged
    ? []
    : [{ role: 'forceReload' }, { role: 'toggleDevTools' }];

  return [
    {
      label: label('app.name'),
      submenu: [
        { role: 'about', label: label('menu.app.about') },
        SEPARATOR,
        { label: label('menu.app.settings'), click: () => deps.onOpenSettings() },
        SEPARATOR,
        { role: 'services', label: label('menu.app.services') },
        SEPARATOR,
        { role: 'hide', label: label('menu.app.hide') },
        { role: 'hideOthers', label: label('menu.app.hideOthers') },
        { role: 'unhide', label: label('menu.app.showAll') },
        SEPARATOR,
        { role: 'quit', label: label('menu.app.quit') },
      ],
    },
    {
      label: label('menu.edit'),
      submenu: [
        { role: 'undo', label: label('menu.edit.undo') },
        { role: 'redo', label: label('menu.edit.redo') },
        SEPARATOR,
        { role: 'cut', label: label('menu.edit.cut') },
        { role: 'copy', label: label('menu.edit.copy') },
        { role: 'paste', label: label('menu.edit.paste') },
        { role: 'pasteAndMatchStyle', label: label('menu.edit.pasteAndMatchStyle') },
        { role: 'delete', label: label('menu.edit.delete') },
        { role: 'selectAll', label: label('menu.edit.selectAll') },
      ],
    },
    {
      label: label('menu.view'),
      submenu: [
        { role: 'reload', label: label('menu.view.reload') },
        ...developerItems,
        SEPARATOR,
        { label: label('menu.view.resetZoom'), click: () => deps.onReadingZoom?.('reset') },
        { label: label('menu.view.zoomIn'), click: () => deps.onReadingZoom?.('in') },
        { label: label('menu.view.zoomOut'), click: () => deps.onReadingZoom?.('out') },
      ],
    },
    { label: label('menu.conversation'), submenu: conversationItems },
    {
      label: label('menu.window'),
      role: 'window',
      submenu: [
        { role: 'minimize', label: label('menu.window.minimize') },
        { role: 'zoom', label: label('menu.window.zoom') },
        SEPARATOR,
        { role: 'close', label: label('menu.window.close') },
        SEPARATOR,
        { role: 'front', label: label('menu.window.front') },
      ],
    },
  ];
}

export function installAppMenu(deps: AppMenuDeps): void {
  if (process.platform !== 'darwin') return;
  const template = buildMacMenuTemplate(getLangCache(), deps, app.isPackaged, getConversationMenuState());
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
