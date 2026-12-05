import type { SelectionHint } from './markdownBlocks';

export interface SelectionSnapshot {
  text: string;
  range: Range;
  turnIndex: number;
  answer: HTMLElement;
  anchor: HTMLElement;
  anchorBlock: { index: number; count: number };
  hint: SelectionHint;
}

const BLOCK_SELECTOR = 'p, li, blockquote, td, th, h1, h2, h3, h4, h5, h6, pre';
export const ANSWER_SELECTOR = '.md-response[data-find-scope]';

function elementOf(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

function topLevelChild(answer: HTMLElement, node: Node): HTMLElement | null {
  let element = elementOf(node);
  while (element && element.parentElement !== answer) element = element.parentElement;
  return element instanceof HTMLElement ? element : null;
}

function visibleLength(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export const NOT_SOURCE = '.katex, svg, [data-find-omit], [data-selection-ignore], button';

function sourceLikeLengthBefore(answer: HTMLElement, range: Range): number {
  const walker = document.createTreeWalker(answer, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest(NOT_SOURCE) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let count = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (text === range.startContainer) return count + visibleLength(text.data.slice(0, range.startOffset));
    if (range.comparePoint(text, 0) >= 0) break;
    count += visibleLength(text.data);
  }
  return count;
}

function renderedBlockIndex(answer: HTMLElement, anchor: HTMLElement): { index: number; count: number } {
  const blocks = [...answer.children].filter((child) => !child.matches('[data-selection-ignore], [data-find-omit], section.footnotes, .footnotes'));
  return { index: blocks.indexOf(anchor), count: blocks.length };
}

export function snapshotAnswerSelection(selection: Selection | null = window.getSelection()): SelectionSnapshot | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const common = elementOf(range.commonAncestorContainer);
  const answer = common?.closest<HTMLElement>(ANSWER_SELECTOR) ?? null;
  if (!answer) return null;
  const turn = answer.closest('[data-turn-index]')?.getAttribute('data-turn-index');
  const turnIndex = turn ? Number.parseInt(turn, 10) : Number.NaN;
  const anchor = topLevelChild(answer, range.endContainer);
  const text = selection.toString();
  if (!Number.isInteger(turnIndex) || !anchor || !text.trim()) return null;

  const block = common?.closest(BLOCK_SELECTOR);
  return {
    text,
    range: range.cloneRange(),
    turnIndex,
    answer,
    anchor,
    anchorBlock: renderedBlockIndex(answer, anchor),
    hint: {
      ...(block && answer.contains(block) ? { context: block.textContent ?? '' } : {}),
      before: sourceLikeLengthBefore(answer, range),
    },
  };
}
