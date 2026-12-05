import type { Element, ElementContent, Root } from 'hast';
import { displayWidth } from './displayWidth';

export const TIGHT_COLUMN_MAX_WIDTH = 16;

export const TIGHT_TABLE_BUDGET = 40;

export const TIGHT_CELL_CLASS = 'md-col-tight';

const SECTION_TAGS = new Set(['thead', 'tbody', 'tfoot']);
const CELL_TAGS = new Set(['th', 'td']);

function isElement(node: ElementContent | Root['children'][number]): node is Element {
  return node.type === 'element';
}

function cellText(node: ElementContent): string {
  if (node.type === 'text') return node.value;
  if (!isElement(node)) return '';
  if (node.tagName === 'br') return '\n';
  return node.children.map(cellText).join('');
}

function widestLine(text: string): number {
  return Math.max(0, ...text.split('\n').map((line) => displayWidth(line.trim())));
}

function tableRows(table: Element): Element[] {
  return table.children.filter(isElement).flatMap((child) => {
    if (child.tagName === 'tr') return [child];
    if (!SECTION_TAGS.has(child.tagName)) return [];
    return child.children.filter(isElement).filter((row) => row.tagName === 'tr');
  });
}

function rowCells(row: Element): Element[] {
  return row.children.filter(isElement).filter((cell) => CELL_TAGS.has(cell.tagName));
}

export function pickTightColumns(widths: readonly number[]): Set<number> {
  const short = widths
    .map((width, index) => ({ width, index }))
    .filter(({ width }) => width <= TIGHT_COLUMN_MAX_WIDTH);
  if (short.length === widths.length) return new Set();
  short.sort((a, b) => a.width - b.width || a.index - b.index);
  const picked = new Set<number>();
  let used = 0;
  for (const { width, index } of short) {
    if (used + width > TIGHT_TABLE_BUDGET) break;
    used += width;
    picked.add(index);
  }
  return picked;
}

function addCellClass(cell: Element): void {
  const current = cell.properties.className;
  const classes = Array.isArray(current) ? current : current ? [String(current)] : [];
  cell.properties.className = [...classes, TIGHT_CELL_CLASS];
}

function markTable(table: Element): void {
  const rows = tableRows(table).map(rowCells);
  const widths: number[] = [];
  for (const cells of rows) {
    cells.forEach((cell, index) => {
      widths[index] = Math.max(widths[index] ?? 0, widestLine(cellText(cell)));
    });
  }
  const tight = pickTightColumns(widths);
  if (tight.size === 0) return;
  for (const cells of rows) {
    cells.forEach((cell, index) => {
      if (tight.has(index)) addCellClass(cell);
    });
  }
}

function visit(node: Root | Element): void {
  for (const child of node.children) {
    if (!isElement(child)) continue;
    if (child.tagName === 'table') markTable(child);
    else visit(child);
  }
}

export function rehypeTightTableColumns() {
  return (tree: Root): void => { visit(tree); };
}
