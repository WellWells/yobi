import * as path from 'node:path';
import type { KnowledgeBase } from '../../shared/knowledgeBase';
import { readKnowledgeCut } from '../../shared/knowledgeStatus';
import type { KnowledgeAnalysisEvent, KnowledgeCut } from '../../shared/knowledgeStatus';
import { fenceUntrusted } from '../../shared/promptFencing';
import { KB_NOTE_SECTIONS } from '../../shared/kbNote';
import { storeFinishedSummary } from './kbFinishedSummary';
import type { KbIndex } from './kbIndex';
import { indexedContent } from './kbMoved';

export const KB_ANALYZE_TEXT_MAX = 60_000;
export const KB_ANALYZE_PAGES_MAX = 5;
export const KB_AI_TEXT_MAX = 200_000;

export type AnalyzeInput =
  | { kind: 'text'; text: string }
  | { kind: 'file'; attachments: string[] }
  | { kind: 'images'; files: string[] };

export type AnalyzeRefusal = 'kb.analyze.error.noUpload' | 'kb.analyze.error.noImages' | null;

export const KB_ANALYZE_ERROR_KEYS = [
  'kb.analyze.error.noUpload', 'kb.analyze.error.noImages', 'kb.analyze.error.gone', 'kb.analyze.error.notReady', 'kb.analyze.error.empty',
] as const;

export interface ModelAbilities {
  web: boolean;
  uploads: boolean;
  images: boolean;
  renderPdf: boolean;
}

export function planAnalyzeInput(file: string, ownText: string, model: ModelAbilities): { input: 'text' | 'file' | 'images' } | { refused: Exclude<AnalyzeRefusal, null> } {
  if (ownText.trim()) return { input: 'text' };
  if (model.uploads) return { input: 'file' };
  const isPdf = path.extname(file).toLowerCase() === '.pdf';
  if (model.images && (!isPdf || model.renderPdf)) return { input: 'images' };
  return { refused: model.web ? 'kb.analyze.error.noUpload' : 'kb.analyze.error.noImages' };
}

export function analyzePrompt(fileName: string, language: string, text: string | null): string {
  const source = text === null
    ? 'DOCUMENT: the attached file (a scan or picture: read it from the image).'
    : `DOCUMENT (its text, already extracted):\n${fenceUntrusted('document', text)}`;
  return [
    `TASK: Write a source guide for the document "${fileName}": what it is and what it says, so it can be found by search later and questions can be answered from it.`,
    source,
    'OUTPUT RULES (critical):',
    `- Write in ${language}. Plain text, no Markdown, no preamble or closing remarks.`,
    `- Five sections, in this order, each starting with its label on its own line: ${KB_NOTE_SECTIONS.map((label) => `${label}:`).join(', ')}`,
    '- SUMMARY: one paragraph of 2 to 5 sentences: the kind of document, who issued it and for whom, the date or period it covers, its purpose and main content.',
    '- KEY TOPICS: 3 to 6 short noun phrases naming the main subjects, one per line.',
    '- KEY FACTS: one per line as "label: value": names, organisations, amounts with currency, dates, account and ID numbers, exactly as printed.',
    '- SEARCH TERMS: words someone would use to look for this document, with synonyms and common other names, comma-separated.',
    '- FULL TEXT: for a scan or picture, its text transcribed as printed, numbers exact; when the document text was given above, write only "-".',
    '- Only what the document says: never guess a value that is not in it.',
  ].join('\n');
}

export interface AnalyzeJob {
  kbId: string;
  path: string;
  model: string;
}

export interface AnalyzeDeps {
  findKb: (id: string) => KnowledgeBase | undefined;
  index: (kb: KnowledgeBase) => KbIndex;
  resolve: (kb: KnowledgeBase, rel: string) => string | null;
  abilities: (model: string) => ModelAbilities;
  renderPages: (file: string, maxPages: number, signal: AbortSignal) => Promise<{ files: string[]; pages?: number; cleanup: () => void }>;
  ask: (model: string, prompt: string, input: AnalyzeInput, signal: AbortSignal) => Promise<string>;
  language: () => string;
  describeError: (error: unknown) => string;
  emit: (event: KnowledgeAnalysisEvent) => void;
  stored: (kb: KnowledgeBase) => void;
  log: (line: string) => void;
}

export class KbAnalyzeQueue {
  private readonly jobs: AnalyzeJob[] = [];
  private current: { job: AnalyzeJob; controller: AbortController } | null = null;

  constructor(private readonly deps: AnalyzeDeps) {}

  private same(a: AnalyzeJob, kbId: string, rel: string): boolean {
    return a.kbId === kbId && a.path === rel;
  }

  add(kbId: string, rels: readonly string[], model: string): void {
    for (const rel of rels) {
      if (this.current && this.same(this.current.job, kbId, rel)) continue;
      const waiting = this.jobs.findIndex((job) => this.same(job, kbId, rel));
      if (waiting >= 0) this.jobs.splice(waiting, 1);
      this.jobs.push({ kbId, path: rel, model });
      this.deps.emit({ kbId, path: rel, state: 'queued' });
    }
    void this.pump();
  }

  cancel(kbId: string, rels: readonly string[] = []): void {
    const hit = (job: AnalyzeJob): boolean => job.kbId === kbId && (rels.length === 0 || rels.includes(job.path));
    for (let i = this.jobs.length - 1; i >= 0; i -= 1) {
      const job = this.jobs[i];
      if (!job || !hit(job)) continue;
      this.jobs.splice(i, 1);
      this.deps.emit({ kbId, path: job.path, state: 'cancelled' });
    }
    if (this.current && hit(this.current.job)) this.current.controller.abort();
  }

  pending(kbId: string): KnowledgeAnalysisEvent[] {
    const running = this.current?.job.kbId === kbId ? [{ kbId, path: this.current.job.path, state: 'running' as const }] : [];
    return [...running, ...this.jobs.filter((job) => job.kbId === kbId).map((job) => ({ kbId, path: job.path, state: 'queued' as const }))];
  }

  private async pump(): Promise<void> {
    if (this.current) return;
    const job = this.jobs.shift();
    if (!job) return;
    const controller = new AbortController();
    this.current = { job, controller };
    this.deps.emit({ kbId: job.kbId, path: job.path, state: 'running' });
    try {
      await this.run(job, controller.signal);
      this.deps.emit({ kbId: job.kbId, path: job.path, state: 'done' });
    } catch (err) {
      if (controller.signal.aborted) {
        this.deps.emit({ kbId: job.kbId, path: job.path, state: 'cancelled' });
      } else {
        this.deps.log(`⚠️ [KB] AI description of "${job.path}" failed: ${err instanceof Error ? err.message : String(err)}`);
        this.deps.emit({ kbId: job.kbId, path: job.path, state: 'failed', error: this.deps.describeError(err) });
      }
    } finally {
      this.current = null;
      void this.pump();
    }
  }

  private async run(job: AnalyzeJob, signal: AbortSignal): Promise<void> {
    const kb = this.deps.findKb(job.kbId);
    if (!kb) throw new Error('kb.analyze.error.gone');
    const file = this.deps.resolve(kb, job.path);
    if (!file) throw new Error('kb.analyze.error.gone');
    const index = this.deps.index(kb);
    const row = index.fileByPath(job.path);
    if (!row) throw new Error('kb.analyze.error.notReady');
    const read = { ...row, hash: await indexedContent(file, row, signal) };
    signal.throwIfAborted();
    const ownText = index.ownText(job.path, KB_ANALYZE_TEXT_MAX);
    const plan = planAnalyzeInput(file, ownText, this.deps.abilities(job.model));
    if ('refused' in plan) throw new Error(plan.refused);
    const name = path.basename(file);
    let answer: string;
    let cut: KnowledgeCut | undefined;
    if (plan.input === 'text') {
      cut = readKnowledgeCut({ chars: ownText.length, total: row.chars + 2 * Math.max(0, row.chunks - 1) });
      answer = await this.deps.ask(job.model, analyzePrompt(name, this.deps.language(), ownText), { kind: 'text', text: ownText }, signal);
    } else if (plan.input === 'file') {
      answer = await this.deps.ask(job.model, analyzePrompt(name, this.deps.language(), null), { kind: 'file', attachments: [file] }, signal);
    } else {
      const isPdf = path.extname(file).toLowerCase() === '.pdf';
      const pages = isPdf ? await this.deps.renderPages(file, KB_ANALYZE_PAGES_MAX, signal) : { files: [file], cleanup: () => undefined };
      if (isPdf && pages.pages) cut = readKnowledgeCut({ page: pages.files.length, pages: pages.pages });
      try {
        answer = await this.deps.ask(job.model, analyzePrompt(name, this.deps.language(), null), { kind: 'images', files: pages.files }, signal);
      } finally {
        pages.cleanup();
      }
    }
    const text = answer.trim().slice(0, KB_AI_TEXT_MAX);
    if (!text) throw new Error('kb.analyze.error.empty');
    signal.throwIfAborted();
    const now = this.deps.findKb(job.kbId);
    if (!now) throw new Error('kb.analyze.error.gone');
    const stored = await storeFinishedSummary(this.deps.index(now), now.folder, read, { text, model: job.model, at: Date.now(), ...(cut ? { cut } : {}) }, signal);
    if (!stored) throw new Error('kb.analyze.error.gone');
    this.deps.stored(now);
    this.deps.log(`📚 [KB] AI description of "${job.path}" stored${stored === job.path ? '' : ` on "${stored}"`} (${text.length} chars)`);
  }
}
