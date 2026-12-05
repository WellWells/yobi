import { budgetedTranscript, keptMessages, renderTranscript, type TranscriptKeep, type TranscriptLabels } from './lineTranscript';
import type { ParsedMessage } from '../../line/schema';

const SECTION_PREFIX = '## ';

export interface ChatBatch {
  name: string;
  messages: ParsedMessage[];
  keep?: TranscriptKeep;
}

export interface ChatSection {
  name: string;
  text: string;
}

export interface PlannedSection extends ChatSection {
  kept: number;
  dropped: number;
}

export interface TranscriptPlan {
  text: string;
  sections: PlannedSection[];
  kept: number;
  dropped: number;
  starved: boolean;
}

export function sectionHeadingCost(name: string): number {
  return `${SECTION_PREFIX}${name}\n`.length;
}

export function allocateBudget(needs: number[], total: number): number[] {
  const grants = new Array<number>(needs.length).fill(0);
  let remaining = Math.max(0, total);
  const ascending = needs
    .map((need, index) => ({ need: Math.max(0, need), index }))
    .sort((a, b) => a.need - b.need);
  ascending.forEach(({ need, index }, position) => {
    const grant = Math.min(need, Math.floor(remaining / (ascending.length - position)));
    grants[index] = grant;
    remaining -= grant;
  });
  return grants;
}

export function renderChatSections(sections: ChatSection[], options: { headings: boolean }): string {
  const filled = sections.filter((section) => section.text.length > 0);
  if (filled.length === 0) return '';
  if (!options.headings) return filled.map((section) => section.text).join('\n');
  return filled.map((section) => `${SECTION_PREFIX}${section.name}\n${section.text}`).join('\n');
}

function cheapestShowing(batch: ChatBatch, labels: TranscriptLabels): number {
  if (batch.messages.length === 0) return 0;
  return renderTranscript(keptMessages(batch.messages, 1, batch.keep), labels).length;
}

export function planTranscript(
  batches: ChatBatch[],
  maxChars: number,
  labels: TranscriptLabels,
  options: { headings: boolean },
): TranscriptPlan {
  const needs = batches.map((batch) => renderTranscript(batch.messages, labels).length);
  const minimums = batches.map((batch) => cheapestShowing(batch, labels));

  let carried = batches.length;
  let grants = new Array<number>(batches.length).fill(0);
  while (carried > 0) {
    const overhead = options.headings
      ? batches.slice(0, carried).reduce((sum, batch, i) => sum + (needs[i] > 0 ? sectionHeadingCost(batch.name) : 0), 0)
      : 0;
    const share = allocateBudget(needs.slice(0, carried), maxChars - overhead);
    grants = [...share, ...new Array(batches.length - carried).fill(0)];
    if (carried === 1 || !share.some((grant, i) => minimums[i] > 0 && grant < minimums[i])) break;
    carried -= 1;
  }

  const sections = batches.map((batch, index) => ({
    name: batch.name,
    ...budgetedTranscript(batch.messages, grants[index], labels, batch.keep),
  }));
  const kept = sections.reduce((sum, section) => sum + section.kept, 0);
  const dropped = sections.reduce((sum, section) => sum + section.dropped, 0);

  return {
    text: renderChatSections(sections, options),
    sections,
    kept,
    dropped,
    starved: kept === 0 && batches.some((batch) => batch.messages.length > 0),
  };
}
