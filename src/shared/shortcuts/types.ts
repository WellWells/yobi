export interface KeyboardEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export interface ElectronInputLike {
  key: string;
  code: string;
  control: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

export type ShortcutGroup = 'global' | 'nav' | 'chat' | 'flow' | 'files' | 'editor' | 'window';

export type ComboRelation = 'or' | 'each';

export type ShortcutView = 'chat' | 'settings' | 'about' | 'logs' | 'flow';

export type ShortcutScope =
  | { kind: 'global-os' }
  | { kind: 'window' }
  | { kind: 'view'; views: readonly ShortcutView[] }
  | { kind: 'widget'; owner: string }
  | { kind: 'reference'; owner: string };

export type ShortcutFocusArea = 'composer';

export const SHORTCUT_AREA_ATTR = 'data-shortcut-area';

export interface ShortcutGuards {
  requireNoModal?: boolean;
  requireFocusIn?: ShortcutFocusArea;
  blockWhileTyping?: boolean;
  ignoreShift?: boolean;
  phase?: 'bubble' | 'capture';
  stopPropagation?: boolean;
}

export type ShortcutStorage =
  | 'config.shortcuts'
  | 'legacy:hotkey'
  | 'legacy:quickExport'
  | 'legacy:regionHotkey'
  | 'none';

export interface ShortcutDef {
  id: string;
  group: ShortcutGroup;
  scope: ShortcutScope;
  defaultCombo: string | ((isMac: boolean) => string);
  rebindable: boolean;
  guards?: ShortcutGuards;
  storage?: ShortcutStorage;
  aliasCombos?: readonly string[];
  digitPrefix?: string;
  hintKey?: string;
  lockReasonKey?: string;
  displayCombos?: readonly string[];
  comboRelation?: ComboRelation;
}
