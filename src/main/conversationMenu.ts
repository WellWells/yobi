import type { MenuItemConstructorOptions } from 'electron';
import type { ConversationMenuCommand, ConversationMenuTarget } from '../shared/conversationMenu';

export interface ConversationMenuState {
  attached: boolean;
  open: ConversationMenuTarget | null;
}

export interface ConversationMenuContext {
  label: (key: string) => string;
  state: ConversationMenuState;
  run: (command: ConversationMenuCommand, folder?: string) => void;
}

export type ConversationMenuSection = (ctx: ConversationMenuContext) => MenuItemConstructorOptions[];

const DETACHED: ConversationMenuState = { attached: false, open: null };

let state: ConversationMenuState = DETACHED;
const listeners = new Set<() => void>();

export function getConversationMenuState(): ConversationMenuState {
  return state;
}

export function setConversationMenuState(next: ConversationMenuState): void {
  const same = next.attached === state.attached
    && next.open?.path === state.open?.path
    && next.open?.pinned === state.open?.pinned
    && next.open?.folder === state.open?.folder
    && JSON.stringify(next.open?.folders ?? []) === JSON.stringify(state.open?.folders ?? []);
  if (same) return;
  state = next;
  for (const listener of listeners) listener();
}

export function detachConversationMenu(): void {
  setConversationMenuState(DETACHED);
}

export function onConversationMenuChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function item(ctx: ConversationMenuContext, key: string, command: ConversationMenuCommand, enabled: boolean): MenuItemConstructorOptions {
  return { label: ctx.label(key), enabled, click: () => ctx.run(command) };
}

const newSection: ConversationMenuSection = (ctx) => [
  item(ctx, 'menu.conversation.new', 'new', ctx.state.attached),
];

const pinSection: ConversationMenuSection = (ctx) => {
  const open = ctx.state.open;
  return [
    item(ctx, open?.pinned ? 'menu.conversation.unpin' : 'menu.conversation.pin', 'togglePin', open !== null),
    item(ctx, 'menu.conversation.editTitle', 'editTitle', open !== null),
  ];
};

const fileSection: ConversationMenuSection = (ctx) => {
  const enabled = ctx.state.open !== null;
  return [
    item(ctx, 'menu.conversation.reveal', 'reveal', enabled),
    {
      label: ctx.label('menu.conversation.export'),
      enabled,
      submenu: [
        item(ctx, 'menu.conversation.export.pdf', 'exportPdf', enabled),
        item(ctx, 'menu.conversation.export.png', 'exportPng', enabled),
        item(ctx, 'menu.conversation.export.markdown', 'exportMarkdown', enabled),
      ],
    },
  ];
};

const folderSection: ConversationMenuSection = (ctx) => {
  const open = ctx.state.open;
  const others = (open?.folders ?? []).filter((folder) => folder.name !== open?.folder);
  const submenu: MenuItemConstructorOptions[] = others.map((folder) => ({
    label: folder.label,
    click: () => ctx.run('moveToFolder', folder.name),
  }));
  if (open?.folder) submenu.push({ label: ctx.label('context.moveOutOfFolder'), click: () => ctx.run('moveToFolder', '') });
  if (submenu.length > 0) submenu.push({ type: 'separator' });
  submenu.push(item(ctx, 'context.newFolderEllipsis', 'moveToNewFolder', open !== null));
  return [{ label: ctx.label('context.moveToFolder'), enabled: open !== null, submenu }];
};

const deleteSection: ConversationMenuSection = (ctx) => [
  item(ctx, 'menu.conversation.delete', 'delete', ctx.state.open !== null),
];

export const CONVERSATION_MENU_SECTIONS: readonly ConversationMenuSection[] = [
  newSection,
  pinSection,
  folderSection,
  fileSection,
  deleteSection,
];

export function buildConversationMenuItems(
  ctx: ConversationMenuContext,
  sections: readonly ConversationMenuSection[] = CONVERSATION_MENU_SECTIONS,
): MenuItemConstructorOptions[] {
  const groups = sections.map((section) => section(ctx)).filter((group) => group.length > 0);
  return groups.flatMap((group, index) => (index === 0 ? group : [{ type: 'separator' as const }, ...group]));
}
