import type { KeyboardEventLike } from '../../../../shared/shortcuts';
import { matchesShortcut } from '../../store/shortcutStore';

export function wantsPathPaste(event: KeyboardEventLike): boolean {
  return matchesShortcut(event, 'composer.pastePath');
}

function quotePath(filePath: string): string {
  return /\s/.test(filePath) ? `"${filePath}"` : filePath;
}

export function pathPasteText(paths: readonly string[], before: string, after: string): string {
  const joined = paths.map(quotePath).join(' ');
  if (!joined) return '';
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) ? ' ' : '';
  return `${lead}${joined}${trail}`;
}

export function insertPathsAtCaret(field: HTMLTextAreaElement, paths: readonly string[]): string | null {
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  const text = pathPasteText(paths, field.value.slice(0, start), field.value.slice(end));
  if (!text) return null;
  if (document.activeElement === field
    && typeof document.execCommand === 'function'
    && document.execCommand('insertText', false, text)) {
    return null;
  }
  return `${field.value.slice(0, start)}${text}${field.value.slice(end)}`;
}
