import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import type { FeedPreviewResult } from '../../shared/feedPreview';
import { previewFeed } from '../feedPreview';
import { getLangCache } from '../i18n';
import { createPreviewSlots } from './previewSlots';
import type { FeedKindsResult, FeedSkipTryResult } from '../../shared/feedSkip';
import { analyzeFeedKinds, trySkipRules, type SetupAsk } from '../feedSkipSetup';
import { runOneShot } from '../chat/oneShot';
import { oneShotIo } from '../chat/oneShotRequest';
import { config } from '../config';
import { readSkipped } from '../flow/skills/feedSkipLog';

const slots = createPreviewSlots();

export async function handleFeedPreview(event: unknown, raw: unknown): Promise<FeedPreviewResult> {
  const request = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const url = typeof request.url === 'string' ? request.url : '';
  return slots.run(event, request.slot, (signal) => previewFeed(url, signal, getLangCache()));
}

/** Skip-rule setup requests: their own slots, so a feed preview never stops an analysis. */
const skipSlots = createPreviewSlots();

function fields(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The real model call: a one-off request on the step's model (`runOneShot`). */
const setupAsk: SetupAsk = (providerUrl, prompt, signal) => runOneShot(providerUrl, prompt, oneShotIo(signal, () => {}));

export async function handleAnalyzeKinds(event: unknown, raw: unknown, ask: SetupAsk = setupAsk): Promise<FeedKindsResult> {
  const request = fields(raw);
  return skipSlots.run(event, request.slot, (signal) =>
    analyzeFeedKinds(text(request.url), text(request.providerUrl), signal, getLangCache(), config.locale, ask));
}

export async function handleTrySkip(event: unknown, raw: unknown, ask: SetupAsk = setupAsk): Promise<FeedSkipTryResult> {
  const request = fields(raw);
  return skipSlots.run(event, request.slot, (signal) =>
    trySkipRules(text(request.url), text(request.rules), text(request.providerUrl), signal, getLangCache(), config.locale, ask));
}

export function registerFeedPreviewHandlers(): void {
  ipcMain.handle(IPC.RSS_PREVIEW_FEED, (event, request: unknown) => handleFeedPreview(event, request));
  ipcMain.handle(IPC.RSS_CANCEL_PREVIEW, (event, slot: unknown) => {
    slots.cancel(event, slot);
    return true;
  });
  ipcMain.handle(IPC.RSS_ANALYZE_KINDS, (event, request: unknown) => handleAnalyzeKinds(event, request));
  ipcMain.handle(IPC.RSS_TRY_SKIP, (event, request: unknown) => handleTrySkip(event, request));
  ipcMain.handle(IPC.RSS_SKIPPED_LIST, (_event, stepId: unknown) =>
    // The id names a file: only a step id's own characters.
    (typeof stepId === 'string' && /^[\w-]+$/.test(stepId) ? readSkipped(stepId) : []));
  ipcMain.handle(IPC.RSS_CANCEL_SKIP_SETUP, (event, slot: unknown) => {
    skipSlots.cancel(event, slot);
    return true;
  });
}
