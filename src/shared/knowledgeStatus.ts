export interface KnowledgeStatus {
  id: string;
  state: 'idle' | 'indexing' | 'error';
  done: number;
  total: number;
  files: number;
  chunks: number;
  chars: number;
  failed: number;
  capped: boolean;
  syncedAt: number;
  error: string;
  folderMissing: boolean;
}

export type KnowledgeSaveError = 'name' | 'nameTaken' | 'folder' | 'notFound';

export interface KnowledgeSaveRequest {
  id?: string;
  name: string;
  folder: string;
  aliases: string[];
}

export type KnowledgeCut = { page: number; pages: number } | { chars: number; total: number };

export function readKnowledgeCut(raw: unknown): KnowledgeCut | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Record<string, unknown>;
  const whole = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;
  if (whole(value.page) && whole(value.pages) && value.page < value.pages) return { page: value.page, pages: value.pages };
  if (whole(value.chars) && whole(value.total) && value.chars < value.total) return { chars: value.chars, total: value.total };
  return undefined;
}

export function knowledgeCutLabel(cut: KnowledgeCut, summary = false): { key: string; vars: Record<string, string> } {
  const n = (value: number): string => value.toLocaleString('en-US');
  if ('page' in cut) {
    return { key: summary ? 'kb.cut.summaryPages' : 'kb.cut.pages', vars: { page: String(cut.page), pages: String(cut.pages) } };
  }
  return { key: summary ? 'kb.cut.summaryChars' : 'kb.cut.chars', vars: { chars: n(cut.chars), total: n(cut.total) } };
}

export type KnowledgeFileRead = 'text' | 'ocr' | 'ocrPartial' | 'none' | 'pending';

export interface KnowledgeFile {
  path: string;
  size: number;
  mtime: number;
  created: number;
  read: KnowledgeFileRead;
  chars: number;
  error: string;
  ai: { chars: number; model: string; at: number; stale: boolean } | null;
}

export type KnowledgeFilePreview =
  | { kind: 'image'; dataUrl: string }
  | { kind: 'pdf'; data: Uint8Array }
  | { kind: 'pdf'; base64: string }
  | { kind: 'text' }
  | { kind: 'tooLarge' };

export interface KnowledgeFileDetail {
  text: string;
  ai: string;
  aiModel: string;
  cut?: KnowledgeCut;
  aiCut?: KnowledgeCut;
}

export interface KnowledgeSearchResult {
  terms: string[];
  hits: Array<{
    path: string;
    location: string;
    snippet: string;
    summary: boolean;
    matches: number;
  }>;
}

export type KnowledgeAnalysisState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface KnowledgeAnalysisEvent {
  kbId: string;
  path: string;
  state: KnowledgeAnalysisState;
  error?: string;
}

export interface KnowledgeImportResult {
  added: number;
  skipped: number;
  failed: number;
}
