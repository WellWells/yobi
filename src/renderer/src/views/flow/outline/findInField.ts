import { searchTerms, termRanges } from '../../../utils/searchTerms';

export const FIND_HIT_ATTR = 'data-find-hit';

export const FIND_SKIP_ATTR = 'data-find-skip';

type TextField = HTMLTextAreaElement | HTMLInputElement;

export interface FieldHit {
  field: TextField;
  start: number;
  end: number;
}

const TEXT_INPUTS = new Set(['text', 'search', 'url', 'tel']);

function isSearchable(el: Element): el is TextField {
  if (el instanceof HTMLTextAreaElement) return !el.disabled && !el.readOnly;
  return el instanceof HTMLInputElement && TEXT_INPUTS.has(el.type) && !el.disabled && !el.readOnly;
}

export function findFieldHits(root: ParentNode, query: string): FieldHit[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return [];
  const hits: FieldHit[] = [];
  for (const el of root.querySelectorAll('textarea, input')) {
    if (!isSearchable(el) || el.closest(`[${FIND_SKIP_ATTR}]`) || el.checkVisibility?.() === false) continue;
    for (const [start, end] of termRanges(el.value, terms)) hits.push({ field: el, start, end });
  }
  return hits;
}

export interface Span {
  top: number;
  height: number;
}

export interface ScrollView {
  scrollTop: number;
  height: number;
  inset?: number;
  max: number;
}

export function scrollToShow(span: Span, view: ScrollView): number {
  const inset = view.inset ?? 0;
  const visible = span.top >= view.scrollTop + inset && span.top + span.height <= view.scrollTop + view.height;
  if (visible) return view.scrollTop;
  const centred = span.top - inset - (view.height - inset - span.height) / 2;
  return Math.round(Math.min(Math.max(0, view.max), Math.max(0, centred)));
}

const TEXT_LAYOUT = [
  'font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-variant-numeric',
  'font-feature-settings', 'letter-spacing', 'word-spacing', 'line-height', 'text-transform',
  'text-indent', 'tab-size', 'white-space', 'word-break', 'overflow-wrap',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
] as const;

export function lineOfOffset(field: HTMLTextAreaElement, offset: number): Span {
  const style = getComputedStyle(field);
  const px = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0;
  const lineHeight = px('line-height') || px('font-size') * 1.2 || 20;
  const probe = document.createElement('textarea');
  for (const name of TEXT_LAYOUT) probe.style.setProperty(name, style.getPropertyValue(name));
  Object.assign(probe.style, {
    position: 'absolute', top: '0', left: '0', visibility: 'hidden', pointerEvents: 'none',
    boxSizing: 'content-box', borderWidth: '0', overflow: 'hidden', resize: 'none',
    width: `${Math.max(0, field.clientWidth - px('padding-left') - px('padding-right'))}px`,
    height: '0', minHeight: '0', maxHeight: 'none',
  });
  probe.tabIndex = -1;
  probe.setAttribute('aria-hidden', 'true');
  probe.value = field.value.slice(0, offset);
  (field.parentElement ?? document.body).appendChild(probe);
  const bottom = probe.scrollHeight - px('padding-bottom');
  probe.remove();
  return { top: Math.max(px('padding-top'), bottom - lineHeight), height: lineHeight };
}

export function revealInField(hit: FieldHit): Span {
  const { field } = hit;
  const rect = field.getBoundingClientRect();
  if (!(field instanceof HTMLTextAreaElement)) return { top: rect.top, height: rect.height };
  const line = lineOfOffset(field, hit.start);
  if (field.scrollHeight > field.clientHeight) {
    field.scrollTop = scrollToShow(line, { scrollTop: field.scrollTop, height: field.clientHeight, max: field.scrollHeight - field.clientHeight });
  }
  const border = parseFloat(getComputedStyle(field).borderTopWidth) || 0;
  return { top: rect.top + border + line.top - field.scrollTop, height: line.height };
}

export function selectFieldHit({ field, start, end }: FieldHit): void {
  field.focus({ preventScroll: true });
  field.setSelectionRange(start, end);
  field.setAttribute(FIND_HIT_ATTR, '');
  const done = new AbortController();
  const clear = (): void => {
    field.removeAttribute(FIND_HIT_ATTR);
    done.abort();
  };
  for (const type of ['blur', 'input', 'pointerdown'] as const) field.addEventListener(type, clear, { signal: done.signal });
}
