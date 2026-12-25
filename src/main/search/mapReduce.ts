import { byokConcurrencyCeiling } from '../providers/byokClient';
import { Semaphore } from '../flow/lanes';
import { throwIfStopped } from '../flow/stopSignal';
import { sendLog } from '../helpers';
import { isByokTargetUrl } from '../../shared/types';
import { charsPlusBreaks, truncateToCharsPlusBreaks } from '../../shared/textBudget';
import { languageForLocale, runWorkerCompletion } from './synthesize';
import { runByokSearchCompletion } from './byokCall';
import { mapDocInputChars } from './budgets';
import { relevantWindows } from './extract';
import type { SourceDoc } from './types';

const MAP_IDLE_TIMEOUT_MS = 90_000;
const WEB_MAP_TIMEOUT_MS = 300_000;
const IRRELEVANT_MARKER = 'NONE';

const MAP_CONCURRENCY_CAP = 8;

export function mapConcurrency(targetUrl: string): number {
  if (!isByokTargetUrl(targetUrl)) return 1;
  return Math.min(MAP_CONCURRENCY_CAP, byokConcurrencyCeiling(targetUrl));
}

export const MAP_MIN_DOC_CHARS = 1_500;

const MAX_CHUNKS_PER_DOC = 3;

export type PageOutcome = 'kept' | 'irrelevant' | 'failed';

type PageSummary = { outcome: 'kept'; doc: SourceDoc } | { outcome: 'irrelevant' } | { outcome: 'failed'; error: unknown };

export interface DocumentMapper {
  enqueue(doc: SourceDoc): void;
  collect(docs: SourceDoc[], onEach?: (outcome: PageOutcome) => void): Promise<SourceDoc[]>;
}

export function splitForBudget(text: string, budget: number, maxPieces: number): string[] {
  if (budget <= 0 || maxPieces <= 0) return [];
  if (charsPlusBreaks(text) <= budget) return [text];

  const pieces: string[] = [];
  let rest = text;
  while (rest.length > 0 && pieces.length < maxPieces) {
    if (charsPlusBreaks(rest) <= budget || pieces.length === maxPieces - 1) {
      pieces.push(truncateToCharsPlusBreaks(rest, budget));
      break;
    }
    const head = truncateToCharsPlusBreaks(rest, budget);
    const cut = lastBoundary(head);
    pieces.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return pieces.map((piece) => piece.trim()).filter(Boolean);
}

function lastBoundary(head: string): number {
  const floor = Math.floor(head.length / 2);
  for (const marker of ['\n\n', '\n', '。', '. ']) {
    const at = head.lastIndexOf(marker);
    if (at > floor) return at + marker.length;
  }
  return head.length;
}

export function runMapCompletion(targetUrl: string, prompt: string): Promise<string> {
  if (isByokTargetUrl(targetUrl)) return runByokSearchCompletion(prompt, targetUrl, MAP_IDLE_TIMEOUT_MS);
  return runWorkerCompletion(prompt, targetUrl, WEB_MAP_TIMEOUT_MS, 'map');
}

export const MAP_TRIM_CHARS = 12_000;

export function createDocumentMapper(query: string, targetUrl: string, locale: string, trimFor?: string): DocumentMapper {
  const language = languageForLocale(locale);
  const semaphore = new Semaphore(mapConcurrency(targetUrl));
  const started = new Map<number, Promise<PageSummary>>();
  const chunkBudget = mapDocInputChars(targetUrl);
  const trims = trimFor !== undefined && isByokTargetUrl(targetUrl);
  const scoredBy = [query, trimFor ?? ''].filter(Boolean).join('\n');

  const summarize = async (doc: SourceDoc): Promise<PageSummary> => {
    const body = trims ? relevantWindows(doc.text, scoredBy, MAP_TRIM_CHARS) : doc.text;
    if (body.length < doc.text.length) {
      sendLog(`🔎 [Search] map ✂️ [${doc.id}] ${doc.url} — read ${doc.text.length} chars, summarizing the ${body.length} about the question`);
    }
    const pieces = splitForBudget(body, chunkBudget, MAX_CHUNKS_PER_DOC);
    if (pieces.length === 0) return { outcome: 'irrelevant' };
    if (pieces.length > 1) {
      sendLog(`🔎 [Search] map ✂️ [${doc.id}] ${doc.url} — ${doc.text.length} chars over ${chunkBudget}, ${pieces.length} pieces`);
    }
    const summaries: string[] = [];
    const failures: unknown[] = [];
    for (const [index, piece] of pieces.entries()) {
      try {
        const response = await runMapCompletion(targetUrl, buildMapPrompt(query, doc, piece, language));
        const summary = response.trim();
        if (summary && !isIrrelevant(summary)) summaries.push(summary);
      } catch (err) {
        failures.push(err);
        const label = pieces.length > 1 ? `[${doc.id}.${index + 1}]` : `[${doc.id}]`;
        sendLog(`🔎 [Search] map ✗ ${label} ${doc.url} — ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (summaries.length === 0) {
      if (failures.length > 0) return { outcome: 'failed', error: failures[0] };
      sendLog(`🔎 [Search] map – [${doc.id}] no relevant content — dropped`);
      return { outcome: 'irrelevant' };
    }
    const text = summaries.join('\n');
    sendLog(`🔎 [Search] map ✓ [${doc.id}] ${doc.url} (${text.length} chars)`);
    return { outcome: 'kept', doc: { ...doc, text } };
  };

  const run = (doc: SourceDoc): Promise<PageSummary> => {
    if (doc.text.length <= MAP_MIN_DOC_CHARS) {
      sendLog(`🔎 [Search] map ⤳ [${doc.id}] ${doc.url} (${doc.text.length} chars — carried whole)`);
      return Promise.resolve({ outcome: 'kept', doc });
    }
    return semaphore.runExclusive(() => summarize(doc));
  };

  const start = (doc: SourceDoc): Promise<PageSummary> => {
    const existing = started.get(doc.id);
    if (existing) return existing;
    const fresh = run(doc);
    started.set(doc.id, fresh);
    return fresh;
  };

  return {
    enqueue(doc) {
      start(doc);
    },
    async collect(docs, onEach) {
      const settled = await Promise.all(docs.map((doc) => start(doc).then((result) => {
        onEach?.(result.outcome);
        return result;
      })));
      const kept = settled.flatMap((result) => (result.outcome === 'kept' ? [result.doc] : []));
      if (kept.length === 0) {
        throwIfStopped();
        const failed = settled.find((result) => result.outcome === 'failed');
        if (failed?.outcome === 'failed') throw failed.error;
      }
      return kept.map((doc, index) => ({ ...doc, id: index + 1 }));
    },
  };
}

export async function mapDocuments(
  docs: SourceDoc[],
  query: string,
  targetUrl: string,
  locale: string,
  onEach?: (outcome: PageOutcome) => void,
  trimFor?: string,
): Promise<SourceDoc[]> {
  const mapper = createDocumentMapper(query, targetUrl, locale, trimFor);
  for (const doc of docs) mapper.enqueue(doc);
  return mapper.collect(docs, onEach);
}

function isIrrelevant(summary: string): boolean {
  return summary.replace(/[.。\s]/g, '').toUpperCase() === IRRELEVANT_MARKER;
}

function buildMapPrompt(query: string, doc: SourceDoc, body: string, language: string): string {
  return [
    `Extract from the source below only the facts, figures and quotes that help answer the question. Write them as concise bullet points in ${language}.`,
    'Use ONLY the source content — never add outside knowledge.',
    `If the source is irrelevant to the question, reply with exactly ${IRRELEVANT_MARKER} and nothing else.`,
    '',
    `## Question`,
    query,
    '',
    `## Source: ${doc.title}${doc.publishedAt ? ` (published ${doc.publishedAt})` : ''}`,
    body,
  ].join('\n');
}
