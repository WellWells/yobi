import { isComposingKey } from '../utils/imeKeys';

export const AI_NAME_BUTTON_ATTR = 'data-ai-name-button';
export const AI_MODEL_MENU_ATTR = 'data-ai-model-menu';

export function isAiNameTarget(node: EventTarget | null): boolean {
  if (!node || typeof (node as Element).closest !== 'function') return false;
  return (node as Element).closest(`[${AI_MODEL_MENU_ATTR}],[${AI_NAME_BUTTON_ATTR}]`) !== null;
}

export type RenameMode = 'rename' | 'field';
export type RenameKeyAction = 'commit' | 'cancel' | 'none';

export function renameKeyAction(
  event: { key: string; isComposing: boolean; keyCode: number },
  mode: RenameMode,
): RenameKeyAction {
  if (isComposingKey(event)) return 'none';
  if (event.key === 'Escape') return 'cancel';
  if (event.key === 'Enter' && mode === 'rename') return 'commit';
  return 'none';
}
