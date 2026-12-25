const MARK = 'data-reader-block';
const HEADINGS: ReadonlySet<string> = new Set(['h2', 'h3', 'h4']);
const FURNITURE = 'nav, footer, header, aside, form, figure, figcaption, button, noscript, template, '
  + '[role="navigation"], [role="complementary"], [aria-hidden="true"], [hidden]';
const WIDE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;
const MIN_PROSE_WIDTH = 80;
const MAX_LINK_SHARE = 0.5;
const MIN_KEPT = 2;
const MIN_SCOPE_SHARE = 0.8;

export interface ReaderBlock {
  html: string;
  prose: boolean;
  heading: boolean;
  shape: string;
  scope: Element | null;
  parent: Element | null;
}

interface Step {
  element: Element;
  article: Element | null;
  main: Element | null;
}

function lettersOf(element: Element): string {
  return (element.textContent ?? '').replace(/\s+/g, '');
}

function isProse(element: Element): boolean {
  const letters = lettersOf(element);
  if (letters.length + 2 * (letters.match(WIDE)?.length ?? 0) < MIN_PROSE_WIDTH) return false;
  const linked = [...element.querySelectorAll('a')].reduce((sum, link) => sum + lettersOf(link).length, 0);
  return linked < letters.length * MAX_LINK_SHARE;
}

export function markBlocks(document: Document): ReaderBlock[] {
  const blocks: ReaderBlock[] = [];
  const pending: Step[] = document.body ? [{ element: document.body, article: null, main: null }] : [];
  for (let step = pending.pop(); step; step = pending.pop()) {
    const { element } = step;
    if (element.matches(FURNITURE)) continue;
    const tag = element.localName;
    if (tag === 'p' || HEADINGS.has(tag)) {
      const parent = element.parentElement;
      const html = element.outerHTML;
      element.setAttribute(MARK, String(blocks.length));
      blocks.push({
        html,
        prose: tag === 'p' && isProse(element),
        heading: tag !== 'p',
        shape: `${element.className}|${parent?.localName ?? ''}.${parent?.className ?? ''}`,
        scope: step.article ?? step.main,
        parent,
      });
      continue;
    }
    const article = tag === 'article' ? element : step.article;
    const main = tag === 'main' || element.getAttribute('role') === 'main' ? element : step.main;
    for (const child of [...element.children].reverse()) pending.push({ element: child, article, main });
  }
  return blocks;
}

function articleScope(kept: readonly ReaderBlock[]): Element | null {
  const counts = new Map<Element | null, number>();
  for (const { scope } of kept) counts.set(scope, (counts.get(scope) ?? 0) + 1);
  const [scope, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return count >= kept.length * MIN_SCOPE_SHARE ? scope : null;
}

function lostBlocks(blocks: readonly ReaderBlock[], isKept: (index: number) => boolean): Set<number> {
  const lost = new Set<number>();
  const kept = blocks.filter((block, index) => block.prose && isKept(index));
  const shapes = new Map<string, number>();
  for (const { shape } of kept) shapes.set(shape, (shapes.get(shape) ?? 0) + 1);
  const scope = articleScope(kept);
  if (!scope) return lost;
  blocks.forEach((block, index) => {
    if (!block.prose || isKept(index) || block.scope !== scope || (shapes.get(block.shape) ?? 0) < MIN_KEPT) return;
    const above = blocks[index - 1];
    if (above?.heading && above.parent === block.parent && !isKept(index - 1)) lost.add(index - 1);
    lost.add(index);
  });
  return lost;
}

export function restoreLostBlocks(content: Element, blocks: readonly ReaderBlock[]): boolean {
  const kept = new Map<number, Element>();
  for (const element of content.querySelectorAll(`[${MARK}]`)) kept.set(Number(element.getAttribute(MARK)), element);
  const lost = lostBlocks(blocks, (index) => kept.has(index));
  let above: Element | null = null;
  blocks.forEach((block, index) => {
    const own = kept.get(index);
    if (own) {
      above = own;
    } else if (lost.has(index)) {
      const holder = content.ownerDocument.createElement('div');
      holder.innerHTML = block.html;
      if (above) above.after(holder);
      else content.prepend(holder);
      above = holder;
    }
  });
  return lost.size > 0;
}
