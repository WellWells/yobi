import { findMatches, type FindOptions } from './findMatches';
import { REVEAL_EVENT } from '../components/chat/CollapsibleContent';
import { releaseFollow } from '../hooks/useStickToBottom';

const SCOPE = '[data-find-scope]';
const OMIT = '[data-find-omit], .katex-mathml, svg, button, textarea, style, script, [data-post-card] > p:first-child, [data-said-above]';
const BLOCK = 'p, li, td, th, h1, h2, h3, h4, h5, h6, pre, blockquote, dt, dd, summary, figcaption';

export const HIGHLIGHT_ALL = 'yobi-find';
export const HIGHLIGHT_CURRENT = 'yobi-find-current';

interface Piece {
  node: Text;
  start: number;
}

function joinScope(scope: Element): { text: string; pieces: Piece[] } {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest(OMIT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const pieces: Piece[] = [];
  let text = '';
  let block: Element | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const textNode = node as Text;
    const nodeBlock = textNode.parentElement?.closest(BLOCK) ?? null;
    if (pieces.length > 0 && nodeBlock !== block) text += '\n';
    block = nodeBlock;
    pieces.push({ node: textNode, start: text.length });
    text += textNode.data;
  }
  return { text, pieces };
}

function locate(pieces: Piece[], offset: number, atEnd: boolean): { node: Text; offset: number } {
  let lo = 0;
  let hi = pieces.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const startsAfter = atEnd ? pieces[mid].start >= offset : pieces[mid].start > offset;
    if (startsAfter) hi = mid - 1;
    else lo = mid;
  }
  const piece = pieces[lo];
  return { node: piece.node, offset: offset - piece.start };
}

export function collectMatches(root: Element, query: string, options: FindOptions): Range[] {
  if (!query) return [];
  const ranges: Range[] = [];
  for (const scope of root.querySelectorAll(SCOPE)) {
    if (scope.parentElement?.closest(SCOPE)) continue;
    if (typeof scope.checkVisibility === 'function' && !scope.checkVisibility()) continue;
    const { text, pieces } = joinScope(scope);
    if (pieces.length === 0) continue;
    for (const [start, end] of findMatches(text, query, options)) {
      const from = locate(pieces, start, false);
      const to = locate(pieces, end, true);
      const range = document.createRange();
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      ranges.push(range);
    }
  }
  return ranges;
}

function highlightsSupported(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
}

export function paintMatches(ranges: Range[], current: number): void {
  if (!highlightsSupported()) return;
  CSS.highlights.set(HIGHLIGHT_ALL, new Highlight(...ranges));
  const active = ranges[current];
  if (!active) {
    CSS.highlights.delete(HIGHLIGHT_CURRENT);
    return;
  }
  const highlight = new Highlight(active);
  highlight.priority = 1;
  CSS.highlights.set(HIGHLIGHT_CURRENT, highlight);
}

export function clearMatches(): void {
  if (!highlightsSupported()) return;
  CSS.highlights.delete(HIGHLIGHT_ALL);
  CSS.highlights.delete(HIGHLIGHT_CURRENT);
}

function revealAncestors(range: Range, container: Element): boolean {
  let opened = false;
  for (let element = range.startContainer.parentElement; element && element !== container; element = element.parentElement) {
    if (element.hasAttribute('data-clamped')) {
      element.dispatchEvent(new Event(REVEAL_EVENT));
      opened = true;
    }
    if (element instanceof HTMLDetailsElement && !element.open) {
      element.open = true;
      opened = true;
    }
  }
  return opened;
}

const MATCH_VIEW_OFFSET = 1 / 3;
const EDGE_MARGIN_PX = 48;

function scrollToRange(range: Range, container: HTMLElement): void {
  for (let element = range.startContainer.parentElement; element && element !== container; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth + 1) continue;
    const overflowX = getComputedStyle(element).overflowX;
    if (overflowX !== 'auto' && overflowX !== 'scroll') continue;
    const box = element.getBoundingClientRect();
    const rect = range.getBoundingClientRect();
    if (rect.left < box.left || rect.right > box.right) {
      element.scrollLeft += rect.left - box.left - box.width / 2;
    }
  }
  const view = container.getBoundingClientRect();
  const rect = range.getBoundingClientRect();
  if (rect.top >= view.top + EDGE_MARGIN_PX && rect.bottom <= view.bottom - EDGE_MARGIN_PX) return;
  container.scrollTop += rect.top - view.top - view.height * MATCH_VIEW_OFFSET;
}

export function revealMatch(range: Range, container: HTMLElement): void {
  releaseFollow(range.startContainer.parentElement);
  if (!revealAncestors(range, container)) {
    scrollToRange(range, container);
    return;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => scrollToRange(range, container)));
}
