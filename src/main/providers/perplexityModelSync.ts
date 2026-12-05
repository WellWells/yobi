import type { BrowserWindow, WebContents } from 'electron';
import { config, normalizePerplexityModelChoice, saveConfig } from '../config';
import { sendLog, sendToRenderer } from '../helpers';
import { WORKER_USER_AGENTS } from '../userAgent';
import { applyWorkerUserAgent } from '../clientHints';
import { isProviderHost, navigateAndWait, sleep } from './common';
import { countElements, executeWithTimeout } from './automationExecutor';
import { IPC, PROVIDER_URLS } from '../../shared/types';
import { needsModelCatalogRestamp } from '../../shared/modelCatalogFreshness';
import {
  EMPTY_PERPLEXITY_CHOICE,
  perplexitySnapshotToCatalog,
  resolvePerplexityTarget,
  samePerplexityCatalogContent,
  samePerplexityChoice,
} from '../../shared/perplexityModels';
import type {
  PerplexityModelChoice,
  PerplexityModelState,
  PerplexityPickerSnapshot,
  PerplexityPickerTarget,
} from '../../shared/perplexityModels';
import { PERPLEXITY_MODEL_TRIGGER_SELECTOR, buildPerplexityModelPickerScript } from './perplexityModelScript';
import type { PerplexityPickerResult } from './perplexityModelScript';
import { isPerplexitySignedIn } from './perplexitySession';

const PICKER_TIMEOUT_MS = 15_000;

export function getPerplexityModelState(): PerplexityModelState {
  return { catalog: config.perplexityModelCatalog, choice: config.perplexityModel };
}

function publish(): void {
  sendToRenderer(IPC.PERPLEXITY_MODEL_CHANGED, getPerplexityModelState());
}

export function setPerplexityModelChoice(patch: Partial<PerplexityModelChoice>): PerplexityModelState {
  const next = normalizePerplexityModelChoice({ ...config.perplexityModel, ...patch });
  if (!samePerplexityChoice(next, config.perplexityModel)) {
    config.perplexityModel = next;
    saveConfig({ perplexityModel: next });
    publish();
  }
  return getPerplexityModelState();
}

export function clearPerplexityModels(): void {
  if (!config.perplexityModelCatalog && samePerplexityChoice(config.perplexityModel, EMPTY_PERPLEXITY_CHOICE)) return;
  config.perplexityModel = EMPTY_PERPLEXITY_CHOICE;
  config.perplexityModelCatalog = null;
  saveConfig({ perplexityModel: EMPTY_PERPLEXITY_CHOICE, perplexityModelCatalog: null });
  publish();
}

async function runPicker(wc: WebContents, target: PerplexityPickerTarget | null): Promise<PerplexityPickerResult> {
  return executeWithTimeout<PerplexityPickerResult>(wc, buildPerplexityModelPickerScript(target), PICKER_TIMEOUT_MS);
}

function remember(snapshot: PerplexityPickerSnapshot, choice: PerplexityModelChoice): void {
  const catalog = snapshot.models.length > 0
    ? perplexitySnapshotToCatalog(snapshot, new Date().toISOString())
    : config.perplexityModelCatalog;
  const catalogChanged = !samePerplexityCatalogContent(config.perplexityModelCatalog, catalog);
  const choiceChanged = !samePerplexityChoice(config.perplexityModel, choice);
  const restamp = snapshot.models.length > 0 && needsModelCatalogRestamp(config.perplexityModelCatalog);
  if (!catalogChanged && !choiceChanged && !restamp) return;
  config.perplexityModelCatalog = catalog;
  config.perplexityModel = choice;
  saveConfig({ perplexityModelCatalog: catalog, perplexityModel: choice });
  if (catalogChanged) sendLog(`🧠 Perplexity model list updated: ${catalog?.models.map((m) => m.label).join(' / ')}`);
  publish();
}

function selectedLabel(snapshot: PerplexityPickerSnapshot): string {
  return snapshot.models.find((m) => m.selected)?.label ?? 'its own choice';
}

export async function syncPerplexityModel(wc: WebContents): Promise<void> {
  try {
    if (!(await isPerplexitySignedIn(wc.session))) return;
    const read = await runPicker(wc, null);
    if (!read.ok) {
      sendLog(`⚠️ Perplexity model menu unavailable (${read.reason}) — sending with the page's current model`);
      return;
    }
    if (read.snapshot.models.length === 0) {
      sendLog('⚠️ Perplexity\'s model menu listed no model to choose — the page may have changed; sending with its current model');
      return;
    }
    const decision = resolvePerplexityTarget(config.perplexityModel, read.snapshot);
    if (decision.unavailable) {
      sendLog(`🧠 Perplexity no longer offers ${decision.unavailable} — leaving the page on ${selectedLabel(read.snapshot)}`);
    }

    let snapshot = read.snapshot;
    const { target } = decision;
    if (target.modelId !== null) {
      const applied = await runPicker(wc, target);
      if (!applied.ok) {
        sendLog(`⚠️ Could not switch the Perplexity model (${applied.reason}) — sending with ${selectedLabel(snapshot)}`);
        remember(snapshot, decision.choice);
        return;
      }
      snapshot = applied.snapshot;
      sendLog(snapshot.models.some((m) => m.id === target.modelId && m.selected)
        ? `🧠 Perplexity switched to ${selectedLabel(snapshot)}`
        : `⚠️ Perplexity did not take the switch — sending with ${selectedLabel(snapshot)}`);
    }
    remember(snapshot, decision.choice);
  } catch (err) {
    sendLog(`⚠️ Perplexity model sync failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function waitForPicker(wc: WebContents, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && (await countElements(wc, PERPLEXITY_MODEL_TRIGGER_SELECTOR)) === 0) {
    await sleep(200);
  }
}

export async function refreshPerplexityModels(workerWin: BrowserWindow, reload = false): Promise<void> {
  const wc = workerWin.webContents;
  if (reload || !isProviderHost(wc.getURL(), 'perplexity') || wc.isLoading()) {
    applyWorkerUserAgent(wc, WORKER_USER_AGENTS.perplexity);
    await navigateAndWait(wc, PROVIDER_URLS.perplexity);
  }
  await waitForPicker(wc, 15_000);
  await syncPerplexityModel(wc);
}

export async function syncPerplexityModelIfParked(workerWin: BrowserWindow | null): Promise<void> {
  if (!workerWin || workerWin.isDestroyed()) return;
  const wc = workerWin.webContents;
  if (wc.isLoading() || !isProviderHost(wc.getURL(), 'perplexity')) return;
  await syncPerplexityModel(wc);
}
