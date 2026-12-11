import { stepDomId } from './stepDomId';
import type { FindSection } from '../flowFind';
import { scrollBehavior } from '../../../utils/motion';
import { findFieldHits, revealInField, scrollToShow, selectFieldHit, type FieldHit } from './findInField';

export const FLOW_SECTION_IDS = { name: 'flow-section-name', trigger: 'flow-section-trigger', settings: 'flow-section-settings', results: 'flow-section-results' } as const;

type Expander = (stepId: string, expand: boolean) => void;
let expander: Expander | null = null;

export function setStepExpander(next: Expander | null): void {
  expander = next;
}

function scrollBoxOf(card: HTMLElement): HTMLElement | null {
  let node = card.parentElement;
  while (node) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
}

export interface LocateOptions {
  expand?: boolean;
  focus?: boolean;
  find?: string;
  nth?: number;
}

const FIND_FRAMES = 8;

function scrollBoxTo(box: HTMLElement, top: number): void {
  if (top === box.scrollTop) return;
  box.scrollTo({ top, behavior: Math.abs(top - box.scrollTop) < box.clientHeight * 1.5 ? scrollBehavior() : 'auto' });
}

function showHeader(card: HTMLElement): void {
  const box = scrollBoxOf(card);
  if (!box) return;
  const header = card.firstElementChild instanceof HTMLElement ? card.firstElementChild : card;
  const boxRect = box.getBoundingClientRect();
  const headRect = header.getBoundingClientRect();
  const margin = parseFloat(getComputedStyle(card).scrollMarginTop) || 0;
  const inView = headRect.top >= boxRect.top + margin && headRect.bottom <= boxRect.bottom;
  if (inView) return;
  const offset = card.getBoundingClientRect().top - boxRect.top - margin;
  scrollBoxTo(box, box.scrollTop + offset);
}

function showHit(card: HTMLElement, hit: FieldHit, select: boolean): void {
  const line = revealInField(hit);
  const box = scrollBoxOf(card);
  if (box) {
    const boxRect = box.getBoundingClientRect();
    const header = card.querySelector<HTMLElement>('[data-step-header]');
    scrollBoxTo(box, scrollToShow(
      { top: box.scrollTop + line.top - boxRect.top, height: line.height },
      { scrollTop: box.scrollTop, height: box.clientHeight, inset: header?.getBoundingClientRect().height ?? 0, max: box.scrollHeight - box.clientHeight },
    ));
  }
  if (select) selectFieldHit(hit);
}

function land(elementId: string, options: LocateOptions, framesLeft: number): void {
  const card = document.getElementById(elementId);
  if (!card) return;
  if (options.find) {
    const hit = findFieldHits(card, options.find)[options.nth ?? 0];
    if (hit) {
      showHit(card, hit, Boolean(options.focus));
      return;
    }
    if (options.expand && framesLeft > 0) {
      requestAnimationFrame(() => land(elementId, options, framesLeft - 1));
      return;
    }
  }
  showHeader(card);
  if (options.focus) {
    card.querySelector<HTMLElement>('[data-step-title]')?.focus({ preventScroll: true });
  }
}

export function locateStep(stepId: string, options: LocateOptions = {}): void {
  expander?.(stepId, Boolean(options.expand));
  requestAnimationFrame(() => land(stepDomId(stepId), options, FIND_FRAMES));
}

export function locateSection(section: FindSection, options: Omit<LocateOptions, 'expand'> = {}): void {
  requestAnimationFrame(() => land(FLOW_SECTION_IDS[section], options, 0));
}
