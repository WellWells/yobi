import { ipcMain, shell } from 'electron';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { IPC, PROVIDER_ATTACHMENT_POLICIES, isByokTargetUrl, providerFromUrl } from '../../shared/types';
import { languageForLocale } from '../../shared/localeLanguage';
import type { KnowledgeBase } from '../../shared/knowledgeBase';
import type { KnowledgeAnalysisEvent, KnowledgeFile, KnowledgeFileDetail, KnowledgeFilePreview, KnowledgeImportResult, KnowledgeSearchResult } from '../../shared/knowledgeStatus';
import { config } from '../config';
import { rememberQuickActionModel } from '../chat/oneShotRequest';
import { getMainWindow, sendLog, sendToRenderer } from '../helpers';
import { getLangCache, localizeUserFacingError, t } from '../i18n';
import { preparePromptForProvider, runAutomation } from '../providers';
import { byokTargetTakesImages, runByokCompletion } from '../providers/byokClient';
import { loadByokImages, withByokImages } from '../providers/byokImages';
import { workerTurn } from '../flow/workerTurn';
import { ensureWorkerWindow } from '../windows';
import { KbAnalyzeQueue, KB_ANALYZE_ERROR_KEYS } from '../knowledge/kbAnalyze';
import type { AnalyzeInput } from '../knowledge/kbAnalyze';
import { deleteKbFiles, importIntoKb, joinKbFiles, readKbPreview, resolveKbFile } from '../knowledge/kbFiles';
import { uploadedName } from '../attachmentStash';
import { ocrAvailable, renderPdfPages } from '../knowledge/kbOcr';
import { foldOlderIndex, knowledgeBaseIndex, refreshKbStatus } from '../knowledge/kbStore';
import { searchKbContent } from '../knowledge/kbContentSearch';
import { listKbFolder, statKbFile } from '../knowledge/kbSync';
import { showOpenDialogForWin } from './context';

const KB_ANALYZE_TIMEOUT_MS = 5 * 60_000;
const DETAIL_TEXT_MAX = 20_000;
const KB_SEARCH_QUERY_MAX = 200;

function findKb(id: unknown): KnowledgeBase | undefined {
  return typeof id === 'string' ? config.knowledgeBases.find((kb) => kb.id === id) : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

async function askModel(model: string, prompt: string, input: AnalyzeInput, signal: AbortSignal): Promise<string> {
  if (isByokTargetUrl(model)) {
    const images = input.kind === 'images' ? await loadByokImages(input.files) : [];
    const { response } = await runByokCompletion(model, withByokImages(prompt, images), KB_ANALYZE_TIMEOUT_MS, signal);
    return response;
  }
  const attachments = input.kind === 'file' ? input.attachments : undefined;
  const result = await workerTurn(model, signal, () => ensureWorkerWindow(model, 'automation'), (win) => {
    const prepared = preparePromptForProvider(prompt, model);
    return runAutomation(win, prepared.prompt, KB_ANALYZE_TIMEOUT_MS, model, attachments);
  });
  return result.response;
}

function describeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if ((KB_ANALYZE_ERROR_KEYS as readonly string[]).includes(message)) return t(getLangCache(), message);
  return localizeUserFacingError(message, getLangCache());
}

const queue = new KbAnalyzeQueue({
  findKb,
  index: (kb) => knowledgeBaseIndex(kb),
  resolve: resolveKbFile,
  abilities: (model) => {
    const web = !isByokTargetUrl(model);
    return {
      web,
      uploads: web && PROVIDER_ATTACHMENT_POLICIES[providerFromUrl(model)].maxFiles > 0,
      images: !web && byokTargetTakesImages(model),
      renderPdf: ocrAvailable(),
    };
  },
  renderPages: async (file, maxPages, signal) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yobi-kb-pages-'));
    const cleanup = (): void => fs.rmSync(dir, { recursive: true, force: true });
    try {
      return { ...await renderPdfPages(file, dir, maxPages, signal), cleanup };
    } catch (err) {
      cleanup();
      throw err;
    }
  },
  ask: askModel,
  language: () => languageForLocale(config.locale),
  describeError,
  emit: (event: KnowledgeAnalysisEvent) => sendToRenderer(IPC.KB_ANALYSIS, event),
  stored: (kb) => refreshKbStatus(kb),
  log: sendLog,
});

export async function listKnowledgeFiles(id: unknown, rel?: unknown): Promise<{ files: KnowledgeFile[]; analysis: KnowledgeAnalysisEvent[] }> {
  const kb = findKb(id);
  if (!kb) return { files: [], analysis: [] };
  if (typeof rel === 'string') {
    const abs = resolveKbFile(kb, rel);
    const file = abs ? await statKbFile(abs, rel).catch(() => null) : null;
    const row = knowledgeBaseIndex(kb).fileByPath(rel);
    return {
      files: file ? joinKbFiles([file], row ? [row] : []) : [],
      analysis: queue.pending(kb.id).filter((event) => event.path === rel),
    };
  }
  const { files } = await listKbFolder(kb.folder).catch(() => ({ files: [] }));
  return { files: joinKbFiles(files, knowledgeBaseIndex(kb).files()), analysis: queue.pending(kb.id) };
}

export function registerKnowledgeFileHandlers(): void {
  ipcMain.handle(IPC.KB_FILES, (_event, id: unknown, rel: unknown) => listKnowledgeFiles(id, rel));

  ipcMain.handle(IPC.KB_FILE_DETAIL, (_event, id: unknown, rel: unknown): KnowledgeFileDetail | null => {
    const kb = findKb(id);
    if (!kb || typeof rel !== 'string') return null;
    const index = knowledgeBaseIndex(kb);
    const row = index.fileByPath(rel);
    return {
      text: index.ownText(rel, DETAIL_TEXT_MAX),
      ai: index.aiText(rel),
      aiModel: row?.aiModel ?? '',
      ...(row?.cut ? { cut: row.cut } : {}),
      ...(row?.aiCut ? { aiCut: row.aiCut } : {}),
    };
  });

  ipcMain.handle(IPC.KB_SEARCH, async (_event, id: unknown, query: unknown): Promise<KnowledgeSearchResult | null> => {
    const kb = findKb(id);
    if (!kb || typeof query !== 'string') return null;
    await foldOlderIndex(kb);
    return searchKbContent(knowledgeBaseIndex(kb), query.slice(0, KB_SEARCH_QUERY_MAX));
  });

  ipcMain.handle(IPC.KB_FILE_PREVIEW, async (_event, id: unknown, rel: unknown): Promise<KnowledgeFilePreview | null> => {
    const kb = findKb(id);
    const file = kb ? resolveKbFile(kb, rel) : null;
    return file ? readKbPreview(file).catch(() => null) : null;
  });

  ipcMain.handle(IPC.KB_PICK_FILES, async (): Promise<string[]> => {
    const picked = await showOpenDialogForWin(getMainWindow(), { properties: ['openFile', 'multiSelections'] });
    return picked.canceled ? [] : picked.filePaths;
  });

  ipcMain.handle(IPC.KB_IMPORT, async (_event, id: unknown, paths: unknown): Promise<KnowledgeImportResult | null> => {
    const kb = findKb(id);
    if (!kb) return null;
    const result = await importIntoKb(kb, strings(paths), uploadedName);
    sendLog(`📚 [KB] "${kb.name}": ${result.added} file(s) added${result.skipped ? `, ${result.skipped} skipped` : ''}${result.failed ? `, ${result.failed} failed` : ''}`);
    return result;
  });

  ipcMain.handle(IPC.KB_DELETE_FILES, async (_event, id: unknown, rels: unknown): Promise<number> => {
    const kb = findKb(id);
    if (!kb) return 0;
    const list = strings(rels);
    queue.cancel(kb.id, list);
    return deleteKbFiles(kb, list, (file) => shell.trashItem(file));
  });

  ipcMain.handle(IPC.KB_OPEN_FILE, async (_event, id: unknown, rel: unknown): Promise<boolean> => {
    const kb = findKb(id);
    const file = kb ? resolveKbFile(kb, rel) : null;
    return file ? await shell.openPath(file) === '' : false;
  });
  ipcMain.handle(IPC.KB_REVEAL_FILE, (_event, id: unknown, rel: unknown): boolean => {
    const kb = findKb(id);
    const file = kb ? resolveKbFile(kb, rel) : null;
    if (!file) return false;
    shell.showItemInFolder(file);
    return true;
  });

  ipcMain.handle(IPC.KB_ANALYZE, (_event, id: unknown, rels: unknown, model: unknown): boolean => {
    const kb = findKb(id);
    if (!kb || typeof model !== 'string' || !/^(https?|byok|byokgroup):\/\//.test(model)) return false;
    rememberQuickActionModel(model);
    queue.add(kb.id, strings(rels), model);
    return true;
  });

  ipcMain.handle(IPC.KB_ANALYZE_CANCEL, (_event, id: unknown, rels: unknown): void => {
    const kb = findKb(id);
    if (kb) queue.cancel(kb.id, strings(rels));
  });

  ipcMain.handle(IPC.KB_AI_CLEAR, (_event, id: unknown, rels: unknown): number => {
    const kb = findKb(id);
    if (!kb) return 0;
    const index = knowledgeBaseIndex(kb);
    const cleared = strings(rels).filter((rel) => index.setAi(rel, '', [], '', 0)).length;
    refreshKbStatus(kb);
    return cleared;
  });
}
