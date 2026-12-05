import type { KeyboardEventLike } from '../../../../shared/shortcuts';
import { matchesShortcut } from '../../store/shortcutStore';

export function wantsComposerClear(
  event: KeyboardEventLike,
  field: Pick<HTMLTextAreaElement, 'selectionStart' | 'selectionEnd'>,
  hasDraft: boolean,
): boolean {
  if (!hasDraft) return false;
  if (field.selectionStart !== field.selectionEnd) return false;
  return matchesShortcut(event, 'chat.clearComposer');
}

export function deleteAllText(field: HTMLTextAreaElement): boolean {
  if (!field.value) return true;
  field.select();
  return typeof document.execCommand === 'function' && document.execCommand('delete');
}
