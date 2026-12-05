import type { BrowserWindow, WebContents } from 'electron';
import { config, normalizeGeminiModelChoice, saveConfig } from '../config';
import { sendLog, sendToRenderer } from '../helpers';
import { WORKER_USER_AGENTS } from '../userAgent';
import { applyWorkerUserAgent } from '../clientHints';
import { isProviderHost, navigateAndWait, sleep } from './common';
import { countElements, executeWithTimeout } from './automationExecutor';
import { IPC, PROVIDER_URLS } from '../../shared/types';
import { needsModelCatalogRestamp } from '../../shared/modelCatalogFreshness';
import {
  resolveGeminiTarget,
  sameCatalogContent,
  sameGeminiChoice,
  snapshotToCatalog,
} from '../../shared/geminiModels';
import type {
  GeminiModelChoice,
  GeminiModelState,
  GeminiPickerSnapshot,
  GeminiPickerTarget,
} from '../../shared/geminiModels';
import { GEMINI_MODE_BUTTON_SELECTOR, buildGeminiModelPickerScript, namedGeminiPickerResult } from './geminiModelScript';
import type { GeminiPickerResult } from './geminiModelScript';
import { GEMINI_SIGNED_OUT_PROMPT_CAP, geminiPromptCap, noteGeminiPageSignIn } from './geminiSignInState';

const PICKER_TIMEOUT_MS = 15_000;

export function getGeminiModelState(): GeminiModelState {
  return { catalog: config.geminiModelCatalog, choice: config.geminiModel };
}

function publish(): void {
  sendToRenderer(IPC.GEMINI_MODEL_CHANGED, getGeminiModelState());
}

export function setGeminiModelChoice(patch: Partial<GeminiModelChoice>): GeminiModelState {
  const next = normalizeGeminiModelChoice({ ...config.geminiModel, ...patch });
  if (!sameGeminiChoice(next, config.geminiModel)) {
    config.geminiModel = next;
    saveConfig({ geminiModel: next });
    publish();
  }
  return getGeminiModelState();
}

async function runPicker(wc: WebContents, target: GeminiPickerTarget | null): Promise<GeminiPickerResult> {
  return namedGeminiPickerResult(
    await executeWithTimeout<GeminiPickerResult>(wc, buildGeminiModelPickerScript(target), PICKER_TIMEOUT_MS),
    config.geminiModelCatalog,
  );
}

function remember(snapshot: GeminiPickerSnapshot, choice: GeminiModelChoice): void {
  const catalog = snapshot.models.length > 0
    ? snapshotToCatalog(snapshot, new Date().toISOString())
    : config.geminiModelCatalog;
  const catalogChanged = !sameCatalogContent(config.geminiModelCatalog, catalog);
  const choiceChanged = !sameGeminiChoice(config.geminiModel, choice);
  const restamp = snapshot.models.length > 0 && needsModelCatalogRestamp(config.geminiModelCatalog);
  if (!catalogChanged && !choiceChanged && !restamp) return;
  config.geminiModelCatalog = catalog;
  config.geminiModel = choice;
  saveConfig({ geminiModelCatalog: catalog, geminiModel: choice });
  if (catalogChanged) sendLog(`🧠 Gemini model list updated: ${catalog?.models.map((m) => m.label).join(' / ')}`);
  publish();
}

function describe(snapshot: GeminiPickerSnapshot): string {
  const model = snapshot.models.find((m) => m.selected)?.label ?? '?';
  if (!snapshot.thinking) return model;
  return `${model}, ${snapshot.thinking.label} ${snapshot.thinking.selected ? 'on' : 'off'}`;
}

function matches(snapshot: GeminiPickerSnapshot, target: GeminiPickerTarget): boolean {
  const modelOk = target.modelId === null || snapshot.models.some((m) => m.id === target.modelId && m.selected);
  const thinkingOk = target.thinking === null || snapshot.thinking?.selected === target.thinking;
  return modelOk && thinkingOk;
}

function notePageSignIn(snapshot: GeminiPickerSnapshot): void {
  if (typeof snapshot.signedIn !== 'boolean' || !noteGeminiPageSignIn(snapshot.signedIn)) return;
  sendLog(geminiPromptCap() > GEMINI_SIGNED_OUT_PROMPT_CAP
    ? `Gemini signed in; prompts up to ${geminiPromptCap().toLocaleString('en-US')}`
    : `Gemini looks signed out on the page; prompts are capped at ${geminiPromptCap().toLocaleString('en-US')}`);
}

export async function syncGeminiModel(wc: WebContents): Promise<void> {
  try {
    const read = await runPicker(wc, null);
    if (!read.ok) {
      sendLog(`⚠️ Gemini model picker unavailable (${read.reason}) — sending with the page's current model`);
      return;
    }
    notePageSignIn(read.snapshot);
    if (read.snapshot.models.length === 0) {
      sendLog('⚠️ Gemini\'s model menu listed no models — Gemini may have changed it; keeping the cached list');
    }
    const decision = resolveGeminiTarget(config.geminiModel, read.snapshot);
    if (decision.unavailable) {
      const gone = config.geminiModelCatalog?.models.find((m) => m.id === decision.unavailable)?.label ?? decision.unavailable;
      const now = read.snapshot.models.find((m) => m.id === decision.choice.modelId)?.label ?? 'its own choice';
      sendLog(`🧠 Gemini no longer offers ${gone} — leaving the page on ${now}`);
    }

    let snapshot = read.snapshot;
    const { target } = decision;
    if (target.modelId !== null || target.thinking !== null) {
      const applied = await runPicker(wc, target);
      if (!applied.ok) {
        sendLog(`⚠️ Could not switch the Gemini model (${applied.reason}) — sending with ${describe(snapshot)}`);
        remember(snapshot, decision.choice);
        return;
      }
      snapshot = applied.snapshot;
      notePageSignIn(snapshot);
      sendLog(matches(snapshot, target)
        ? `🧠 Gemini switched to ${describe(snapshot)}`
        : `⚠️ Gemini did not take the switch — sending with ${describe(snapshot)}`);
    }
    remember(snapshot, decision.choice);
  } catch (err) {
    sendLog(`⚠️ Gemini model sync failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function waitForPicker(wc: WebContents, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && (await countElements(wc, GEMINI_MODE_BUTTON_SELECTOR)) === 0) {
    await sleep(200);
  }
}

export async function refreshGeminiModels(workerWin: BrowserWindow, reload = false): Promise<void> {
  const wc = workerWin.webContents;
  if (reload || !isProviderHost(wc.getURL(), 'gemini') || wc.isLoading()) {
    applyWorkerUserAgent(wc, WORKER_USER_AGENTS.gemini);
    await navigateAndWait(wc, PROVIDER_URLS.gemini);
  }
  await waitForPicker(wc, 15_000);
  await syncGeminiModel(wc);
}

export async function syncGeminiModelIfParked(workerWin: BrowserWindow | null): Promise<void> {
  if (!workerWin || workerWin.isDestroyed()) return;
  const wc = workerWin.webContents;
  if (wc.isLoading() || !isProviderHost(wc.getURL(), 'gemini')) return;
  await syncGeminiModel(wc);
}
