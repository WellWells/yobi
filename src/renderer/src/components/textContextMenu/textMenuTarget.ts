export type TextField = HTMLInputElement | HTMLTextAreaElement;

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number']);

export interface FieldTarget {
  kind: 'field';
  el: TextField;
  start: number;
  end: number;
  canCut: boolean;
  canCopy: boolean;
  canPaste: boolean;
  canSelectAll: boolean;
}

export interface SelectionTarget {
  kind: 'selection';
  text: string;
}

export type TextMenuTarget = FieldTarget | SelectionTarget;

export function isTextField(el: Element | null): el is TextField {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(el.type.toLowerCase());
}

const DROPS_TEXT = '.mantine-Select-input, .mantine-MultiSelect-inputField:not([data-takes-typed]), [inputmode="decimal"]';

export function takesInsertedText(el: Element | null): el is TextField {
  return isTextField(el) && !el.readOnly && !el.disabled && !el.matches(DROPS_TEXT);
}

function fieldOf(target: EventTarget | null): TextField | null {
  if (!(target instanceof Element)) return null;
  if (isTextField(target)) return target;
  const inner = target.closest('input, textarea');
  return isTextField(inner) ? inner : null;
}

function selectionRange(el: TextField): { start: number; end: number } {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;
  return { start: Math.min(start, end), end: Math.max(start, end) };
}

export function resolveTextMenuTarget(target: EventTarget | null, selectedText: string): TextMenuTarget | null {
  const el = fieldOf(target);
  if (el) {
    const { start, end } = selectionRange(el);
    const hasSelection = end > start;
    const secret = el instanceof HTMLInputElement && el.type.toLowerCase() === 'password';
    const editable = !el.readOnly && !el.disabled;
    return {
      kind: 'field',
      el,
      start,
      end,
      canCut: hasSelection && editable && !secret,
      canCopy: hasSelection && !secret,
      canPaste: editable,
      canSelectAll: el.value.length > 0 && !el.disabled,
    };
  }
  if (selectedText.trim().length > 0) return { kind: 'selection', text: selectedText };
  return null;
}

export function keepsSelectionOnPress(e: MouseEvent, mac: boolean): boolean {
  const contextPress = e.button === 2 || (mac && e.button === 0 && e.ctrlKey);
  if (!contextPress) return false;
  const el = fieldOf(e.target);
  if (!el || el.ownerDocument.activeElement !== el) return false;
  return (el.selectionEnd ?? 0) > (el.selectionStart ?? 0);
}

export function restoreField(target: FieldTarget): void {
  target.el.focus();
  try {
    target.el.setSelectionRange(target.start, target.end);
  } catch {
  }
}

export function deleteFromField(target: FieldTarget): void {
  restoreField(target);
  if (typeof document.execCommand === 'function' && document.execCommand('delete')) return;
  insertIntoField(target.el, target.start, target.end, '');
}

export function pasteIntoField(target: FieldTarget, text: string): void {
  restoreField(target);
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
  if (!target.el.dispatchEvent(event)) return;
  insertIntoField(target.el, target.start, target.end, text);
}

export function insertIntoField(el: TextField, start: number, end: number, text: string): void {
  el.focus();
  try {
    el.setSelectionRange(start, end);
  } catch {
  }
  if (document.activeElement === el && typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)) return;
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  const proto = el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const caret = start + text.length;
  try {
    el.setSelectionRange(caret, caret);
  } catch {
  }
}
