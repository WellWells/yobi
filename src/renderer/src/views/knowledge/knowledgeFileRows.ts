import { fillTemplate } from '../../../../shared/fillTemplate';
import { parseKbNote } from '../../../../shared/kbNote';
import { searchForm } from '../../../../shared/kbTokens';
import type { KnowledgeAnalysisEvent, KnowledgeAnalysisState, KnowledgeFile } from '../../../../shared/knowledgeStatus';

export type KnowledgeSummaryStatus = 'running' | 'queued' | 'failed' | 'stale' | 'ready' | 'none';

export type KnowledgeRowTone = 'warning' | 'busy' | 'plain' | 'empty';

export interface KnowledgeRowAnalysis {
  state: KnowledgeAnalysisState;
  error?: string;
}

export function knowledgeSummaryStatus(file: KnowledgeFile, analysis: KnowledgeRowAnalysis | undefined): KnowledgeSummaryStatus {
  if (analysis?.state === 'running') return 'running';
  if (analysis?.state === 'queued') return 'queued';
  if (analysis?.state === 'failed') return 'failed';
  if (file.ai) return file.ai.stale ? 'stale' : 'ready';
  return 'none';
}

export function extractTone(read: KnowledgeFile['read']): KnowledgeRowTone {
  if (read === 'none') return 'warning';
  return read === 'pending' ? 'busy' : 'plain';
}

export function summaryTone(status: KnowledgeSummaryStatus): KnowledgeRowTone {
  if (status === 'failed' || status === 'stale') return 'warning';
  if (status === 'running' || status === 'queued') return 'busy';
  return status === 'none' ? 'empty' : 'plain';
}

export function applyAnalysisEvent(
  current: Readonly<Record<string, KnowledgeRowAnalysis>>,
  event: KnowledgeAnalysisEvent,
): Record<string, KnowledgeRowAnalysis> {
  const next = { ...current };
  if (event.state === 'done' || event.state === 'cancelled') delete next[event.path];
  else next[event.path] = event.error ? { state: event.state, error: event.error } : { state: event.state };
  return next;
}

export const SUMMARY_PREVIEW_MAX = 360;

export function summaryPreview(ai: string): string {
  const note = parseKbNote(ai);
  const text = (note ? note.summary : ai).replace(/\s*\n\s*/g, ' ').trim();
  if (text.length <= SUMMARY_PREVIEW_MAX) return text;
  const cut = text.slice(0, SUMMARY_PREVIEW_MAX);
  const space = cut.lastIndexOf(' ');
  return `${(space > SUMMARY_PREVIEW_MAX * 0.8 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function filterKnowledgeFiles(files: readonly KnowledgeFile[], filter: string): KnowledgeFile[] {
  const words = searchForm(filter.normalize('NFKC')).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...files];
  return files.filter((file) => {
    const name = searchForm(file.path.normalize('NFKC'));
    return words.every((word) => name.includes(word));
  });
}

export function pruneSelection(selected: ReadonlySet<string>, files: readonly KnowledgeFile[]): Set<string> {
  const listed = new Set(files.map((file) => file.path));
  return new Set([...selected].filter((rel) => listed.has(rel)));
}

export function selectionActions(
  selected: ReadonlySet<string>,
  files: readonly KnowledgeFile[],
  analysis: Readonly<Record<string, KnowledgeRowAnalysis>>,
): { withAi: string[]; inQueue: string[] } {
  const withAi: string[] = [];
  const inQueue: string[] = [];
  for (const file of files) {
    if (!selected.has(file.path)) continue;
    if (file.ai) withAi.push(file.path);
    const state = analysis[file.path]?.state;
    if (state === 'queued' || state === 'running') inQueue.push(file.path);
  }
  return { withAi, inQueue };
}

export function extractNoneHint(error: string): string {
  if (error.startsWith('too large:')) return 'kb.page.extract.tooLargeHint';
  if (error.startsWith('empty:')) return 'kb.page.extract.emptyHint';
  return 'kb.page.extract.noneHint';
}

export const DELETE_NAMES_SHOWN = 5;

export function deleteNames(rels: readonly string[], t: (key: string) => string): string {
  const names = rels.slice(0, DELETE_NAMES_SHOWN)
    .map((rel) => fillTemplate(t('kb.page.deleteConfirm.name'), { name: splitKnowledgePath(rel).name }))
    .join(t('kb.page.deleteConfirm.separator'));
  const more = rels.length - DELETE_NAMES_SHOWN;
  const tail = more > 0 ? fillTemplate(t('kb.page.deleteConfirm.more'), { count: String(more) }) : '';
  return `${names}${tail}${t('kb.page.deleteConfirm.listEnd')}`;
}

export function splitKnowledgePath(rel: string): { name: string; folder: string } {
  const cut = rel.lastIndexOf('/');
  return cut < 0 ? { name: rel, folder: '' } : { name: rel.slice(cut + 1), folder: rel.slice(0, cut) };
}
