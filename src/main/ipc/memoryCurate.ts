import { ipcMain } from 'electron';
import * as fs from 'node:fs/promises';
import { IPC } from '../../shared/types';
import {
  MEMORY_IMPORT_EXTENSIONS,
  MEMORY_IMPORT_FILE_MAX_BYTES,
  buildImportProposal,
  parseMemoryImport,
} from '../../shared/memoryTransfer';
import type { MemoryImportResult } from '../../shared/memoryTransfer';
import { languageForLocale } from '../../shared/localeLanguage';
import { toIsoDate } from '../../shared/localTime';
import { MEMORY_CURATE_NOTE_MAX_CHARS, MEMORY_CURATE_OPS, MEMORY_SPLIT_OPS, MEMORY_SPLIT_SOURCE_MAX_CHARS } from '../../shared/memoryCurate';
import type {
  MemoryCurateApplyResult,
  MemoryCuratePick,
  MemoryCurateProposal,
  MemoryCurateProposeRequest,
  MemoryCurateProposeResult,
} from '../../shared/memoryCurate';
import { config, saveConfig } from '../config';
import { askJson } from '../flow/agent/structuredLlm';
import type { FlowExecutorDeps } from '../flow/types';
import { getMainWindow, sendLog } from '../helpers';
import { getLangCache, localizeUserFacingError, t } from '../i18n';
import {
  applyCuration,
  buildCuratePrompt,
  loadUserMemory,
  onUserMemoryChanged,
  sameEntries,
  undoCuration,
  updateUserMemory,
  validateCurateReply,
} from '../memory';
import type { CuratePromptInput, CurationUndo } from '../memory';
import { ensureWorkerWindow, getWorkerWin } from '../windows';
import { showOpenDialogForWin } from './context';

let latest: MemoryCurateProposal | null = null;
let running: AbortController | null = null;
let undo: CurationUndo | null = null;

function curateModelUrl(): string {
  return config.memoryCurateUrl.trim() || config.targetUrl;
}

function rememberModel(providerUrl: string): void {
  if (providerUrl === curateModelUrl()) return;
  config.memoryCurateUrl = providerUrl;
  saveConfig({ memoryCurateUrl: providerUrl });
}

function clip(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, MEMORY_CURATE_NOTE_MAX_CHARS) : '';
}

function workerDeps(providerUrl: string): FlowExecutorDeps {
  return {
    getWorkerWin,
    ensureWorkerWin: () => ensureWorkerWindow(providerUrl, 'automation'),
    getTargetUrl: () => providerUrl,
  };
}

function normalizePicks(raw: unknown): MemoryCuratePick[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): MemoryCuratePick[] => {
    if (!item || typeof item !== 'object') return [];
    const pick = item as Record<string, unknown>;
    if (typeof pick.key !== 'string' || !pick.key) return [];
    return [{ key: pick.key, ...(typeof pick.text === 'string' ? { text: pick.text.slice(0, MEMORY_CURATE_NOTE_MAX_CHARS) } : {}) }];
  });
}

async function propose(request: MemoryCurateProposeRequest): Promise<MemoryCurateProposeResult> {
  const providerUrl = clip(request?.providerUrl) || curateModelUrl();
  rememberModel(providerUrl);
  const state = await loadUserMemory();
  const source = typeof request?.text === 'string' ? request.text.trim().slice(0, MEMORY_SPLIT_SOURCE_MAX_CHARS) : '';
  if (state.entries.length === 0 && !source) return { ok: false, reason: 'empty' };

  running?.abort();
  const controller = new AbortController();
  running = controller;
  const instruction = clip(request?.instruction);
  const feedback = clip(request?.feedback);
  const input: CuratePromptInput = {
    entries: state.entries,
    today: toIsoDate(new Date()),
    language: languageForLocale(config.locale),
    ...(source ? { source } : {}),
    ...(instruction ? { instruction } : {}),
    ...(feedback ? { feedback, ...(latest ? { previous: latest.changes } : {}) } : {}),
  };
  const allowed = source ? MEMORY_SPLIT_OPS : MEMORY_CURATE_OPS;
  sendLog(source
    ? `🧠 [Memory] splitting a ${source.length}-character text into entries${feedback ? ' again, with feedback' : ''}`
    : `🧠 [Memory] tidying ${state.entries.length} entries${feedback ? ' again, with feedback' : ''}`);
  try {
    const result = await askJson({
      basePrompt: buildCuratePrompt(input),
      providerUrl,
      deps: workerDeps(providerUrl),
      timeoutMs: config.responseTimeout,
      validate: (json) => validateCurateReply(json, state.entries, allowed),
      buildRepair: (raw, error) => buildCuratePrompt({ ...input, rejected: { raw, error } }),
      onReject: (error, attempt) => sendLog(`🧠 [Memory] tidy proposal rejected (attempt ${attempt}): ${error}`),
      signal: controller.signal,
    });
    if (controller.signal.aborted) return { ok: false, reason: 'cancelled' };
    if (!result.ok || !result.value) {
      sendLog(`⚠️ [Memory] tidy failed: ${result.error ?? 'no usable proposal'}`);
      return { ok: false, reason: 'failed', error: t(getLangCache(), 'settings.memory.curate.invalidOutput') };
    }
    latest = { id: `curate-${Date.now().toString(36)}`, providerUrl, changes: result.value };
    sendLog(`🧠 [Memory] tidy proposal: ${latest.changes.map((change) => `${change.op}${change.ids.length > 0 ? ` ${change.ids.join('+')}` : ''}`).join(', ') || 'nothing to change'}`);
    return { ok: true, proposal: latest };
  } catch (err: unknown) {
    if (controller.signal.aborted) return { ok: false, reason: 'cancelled' };
    const error = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Memory] tidy failed: ${error}`);
    return { ok: false, reason: 'failed', error: localizeUserFacingError(error, getLangCache()) };
  } finally {
    if (running === controller) running = null;
  }
}

async function importFile(): Promise<MemoryImportResult> {
  const picked = await showOpenDialogForWin(getMainWindow(), {
    properties: ['openFile'],
    filters: [{ name: t(getLangCache(), 'settings.memory.import.filter'), extensions: [...MEMORY_IMPORT_EXTENSIONS] }],
  });
  const filePath = picked.canceled ? undefined : picked.filePaths[0];
  if (!filePath) return { ok: false, reason: 'cancelled' };
  let raw: string;
  try {
    const { size } = await fs.stat(filePath);
    if (size > MEMORY_IMPORT_FILE_MAX_BYTES) return { ok: false, reason: 'tooLarge' };
    raw = await fs.readFile(filePath, 'utf-8');
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Memory] import failed: ${error}`);
    return { ok: false, reason: 'failed', error: localizeUserFacingError(error, getLangCache()) };
  }
  const texts = parseMemoryImport(raw);
  if (texts.length === 0) return { ok: false, reason: 'empty' };
  const { entries } = await loadUserMemory();
  const { proposal, duplicates } = buildImportProposal(texts, entries, `import-${Date.now().toString(36)}`);
  running?.abort();
  latest = proposal;
  sendLog(`🧠 [Memory] import read ${texts.length} lines: ${proposal.changes.length} new, ${duplicates} already remembered`);
  return { ok: true, proposal, duplicates };
}

async function apply(proposalId: unknown, rawPicks: unknown): Promise<MemoryCurateApplyResult> {
  const proposal = latest;
  if (!proposal || proposal.id !== proposalId) return { ok: false, reason: 'expired' };
  const picks = normalizePicks(rawPicks);
  const tally = { applied: 0, skipped: 0, failed: 0 };
  await updateUserMemory((state) => {
    const outcome = applyCuration(state, proposal.changes, picks, new Date().toISOString());
    Object.assign(tally, { applied: outcome.applied, skipped: outcome.skipped, failed: outcome.failed });
    if (outcome.applied === 0) return null;
    undo = { before: state.entries, after: outcome.state.entries };
    return { state: outcome.state, result: true };
  });
  latest = null;
  sendLog(`🧠 [Memory] tidy applied ${tally.applied}, skipped ${tally.skipped}, failed ${tally.failed}`);
  return { ok: true, ...tally, undoable: tally.applied > 0 && undo !== null };
}

export function registerMemoryCurateHandlers(): void {
  onUserMemoryChanged((state) => {
    if (undo && !sameEntries(state.entries, undo.after)) undo = null;
  });

  ipcMain.handle(IPC.MEMORY_CURATE_GET_MODEL, (): string => curateModelUrl());

  ipcMain.handle(IPC.MEMORY_CURATE_PROPOSE, (_event, request: MemoryCurateProposeRequest) => propose(request));

  ipcMain.handle(IPC.MEMORY_CURATE_CANCEL, (): boolean => {
    const wasRunning = running !== null;
    running?.abort();
    return wasRunning;
  });

  ipcMain.handle(IPC.MEMORY_IMPORT_FILE, (): Promise<MemoryImportResult> => importFile());

  ipcMain.handle(IPC.MEMORY_CURATE_APPLY,(_event, proposalId: unknown, picks: unknown) => apply(proposalId, picks));

  ipcMain.handle(IPC.MEMORY_CURATE_UNDO, async (): Promise<{ ok: boolean }> => {
    const slot = undo;
    if (!slot) return { ok: false };
    const { result } = await updateUserMemory((state) => {
      const restored = undoCuration(state, slot);
      return restored ? { state: restored, result: true } : null;
    });
    undo = null;
    return { ok: result === true };
  });
}
