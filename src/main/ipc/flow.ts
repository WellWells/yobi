import { ipcMain, app } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { IPC } from '../../shared/types';
import type { FlowBuildOutcome, FlowBuildRequestPayload, FlowDefinition, ScraperPickRequest, TriggerConfig } from '../../shared/types';
import { buildFlowExportPayload } from '../../shared/flowExport';
import { compactPreview } from '../../shared/textBudget';
import { config, saveConfig } from '../config';
import { buildSafeFileNameFromTitle } from '../files';
import { sendLog, sendToRenderer, sendWebNotification } from '../helpers';
import { loadLanguageData, t } from '../i18n';
import { getCheckpointPath } from '../flow';
import { buildFailureText } from '../flow/flowBuildBroadcast';
import { getLineAccountsOff } from '../flow/messageTriggers';
import { previewSchedule } from '../flow/schedulePreview';
import { setupBlockersFor } from '../flow/flowReadiness';
import { pickSelector } from '../selectorPicker';
import { recordFlowManualStart } from '../flowMeter';
import { parseFlowSaveSource } from '../../shared/flowVersions';
import type { FlowSaveReply } from '../../shared/flowVersions';
import { registerFlowVersionHandlers } from './flowVersions';
import { registerFlowFolderHandlers } from './flowFolders';
import { registerFlowFolderSortHandlers } from './flowFolderSort';
import { stopWithDevice } from '../webClient/deviceWork';
import { showSaveDialogForWin } from './context';
import type { IpcContext } from './context';
import { registerFlowChatCommandHandlers } from './flowChatCommand';

async function andTellPages<T>(change: Promise<T>): Promise<T> {
  const result = await change;
  sendToRenderer(IPC.FLOWS_CHANGED);
  return result;
}

function registerCheckpointHandlers(
  kind: 'rss' | 'scraper' | 'youtube_subs' | 'x_posts' | 'ptt_board' | 'line_read',
  hasChannel: string,
  clearChannel: string,
  logTag: string,
): void {
  ipcMain.handle(hasChannel, async (_event, stepId: string) => {
    try {
      await fs.access(getCheckpointPath(kind, stepId));
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(clearChannel, async (_event, stepId: string) => {
    try {
      await fs.unlink(getCheckpointPath(kind, stepId));
      sendLog(`📡 [Flow] ${logTag} checkpoint cleared for step: ${stepId}`);
      return true;
    } catch {
      return false;
    }
  });
}

export function registerFlowHandlers(ctx: IpcContext): void {
  const { flowManager } = ctx;

  ipcMain.handle(IPC.FLOW_GET_ALL, () => {
    return flowManager?.getAll() ?? [];
  });

  ipcMain.handle(IPC.FLOW_SAVE, async (_event, flow: FlowDefinition, source?: unknown, reviewed?: unknown): Promise<FlowSaveReply> => {
    if (!flowManager) return null;
    const known = flowManager.getAll().some((stored) => stored.id === flow.id);
    const newer: { flow?: FlowDefinition } = {};
    const { publicWebOnly: _publicWebOnly, ...owned } = flow;
    const saved = await flowManager.change(flow.id, (current): FlowDefinition | null => {
      if (current && current.updatedAt !== flow.updatedAt) newer.flow = current;
      if (newer.flow || (known && !current)) return null;
      return reviewed !== true && current?.publicWebOnly === true ? { ...owned, publicWebOnly: true } : owned;
    }, { source: parseFlowSaveSource(source) });
    if (newer.flow) return { savedSince: newer.flow };
    if (saved) sendToRenderer(IPC.FLOWS_CHANGED);
    return saved;
  });

  registerFlowVersionHandlers(ctx);
  const flowFolders = registerFlowFolderHandlers(ctx);
  registerFlowFolderSortHandlers({
    flows: () => flowManager?.getAll() ?? [],
    reorder: async (ids) => (flowManager ? andTellPages(flowManager.reorder(ids)) : []),
    store: flowFolders,
  });

  ipcMain.handle(IPC.FLOW_DELETE, async (_event, flowId: string) => {
    if (!flowManager) return false;
    return andTellPages(flowManager.delete(flowId));
  });

  ipcMain.handle(IPC.FLOW_DELETE_MANY, async (_event, flowIds: string[]) => {
    if (!flowManager) return false;
    return andTellPages(flowManager.deleteMany(flowIds));
  });

  ipcMain.handle(IPC.FLOW_SET_ENABLED_MANY, async (_event, flowIds: string[], enabled: boolean) => {
    if (!flowManager) return [];
    return andTellPages(flowManager.setEnabledMany(flowIds, enabled));
  });

  ipcMain.handle(IPC.FLOW_DUPLICATE, async (_event, flowId: string) => {
    if (!flowManager) return null;
    const duplicated = await andTellPages(flowManager.duplicate(flowId));
    if (duplicated) {
      await flowFolders.adoptDuplicate(flowId, duplicated.id).catch((err: unknown) => {
        sendLog(`⚠️ [Flow] Could not file the copy into its folder: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    return duplicated;
  });

  ipcMain.handle(IPC.FLOW_REORDER, async (_event, orderedIds: string[]) => {
    if (!flowManager) return [];
    return andTellPages(flowManager.reorder(orderedIds));
  });

  ipcMain.handle(IPC.FLOW_EXECUTE, async (_event, flowId: string) => {
    if (!flowManager) return { flowId, success: false, outputs: {}, error: 'FlowManager not available', completedSteps: 0, totalSteps: 0, completedAt: new Date().toISOString() };
    recordFlowManualStart(flowId);
    const stop = new AbortController();
    const letGo = stopWithDevice(stop);
    return flowManager.queueExecutionWithId(flowId, undefined, 'ui', undefined, stop.signal).result.finally(letGo);
  });

  registerFlowChatCommandHandlers(ctx);

  ipcMain.handle(IPC.FLOW_ABORT, async (_event, flowId: string) => {
    if (!flowManager) return false;
    return flowManager.abort(flowId);
  });

  ipcMain.handle(IPC.FLOW_GENERATE, async (_event, request: FlowBuildRequestPayload): Promise<FlowBuildOutcome> => {
    if (!flowManager) return { status: 'failed', phase: 'understand', error: 'FlowManager not available' };
    const desc = (request?.description ?? '').trim();
    if (!desc) return { status: 'failed', phase: 'understand', error: 'Empty description' };

    const providerUrl = (request.providerUrl ?? '').trim();
    if (providerUrl !== config.flowGenerateUrl) {
      config.flowGenerateUrl = providerUrl;
      saveConfig({ flowGenerateUrl: providerUrl });
    }

    const strings = await loadLanguageData(config.locale) ?? {};
    const result = await flowManager.queueBuild(desc, {
      buildId: (request.buildId ?? '').trim() || 'flow-build',
      queueLabel: t(strings, 'flow.generate.queueLabel'),
      ...(providerUrl ? { providerUrl } : {}),
      ...(request.answers?.length ? { answers: request.answers } : {}),
    });

    if (result.status === 'failed') {
      const displayError = compactPreview(buildFailureText(result, strings), 140);
      const body = t(strings, 'flow.generate.failed.body', {
        phase: t(strings, `flow.build.phase.${result.phase}`),
        error: displayError,
      });
      sendWebNotification(t(strings, 'flow.generate.failed.title'), body, 'error');
    } else if (result.status === 'created') {
      const body = t(strings, 'flow.generate.done.body', { name: result.flow.name });
      sendWebNotification(t(strings, 'flow.generate.done.title'), body, 'success');
    }
    return result;
  });

  ipcMain.handle(IPC.FLOW_GET_AI_URL, () => config.flowGenerateUrl);

  ipcMain.handle(IPC.FLOW_PREVIEW_SCHEDULE, (_event, trigger: TriggerConfig) => {
    return previewSchedule(trigger);
  });

  ipcMain.handle(IPC.FLOW_WATCH_MISSING_GET, () => flowManager?.getWatchMissing() ?? []);

  ipcMain.handle(IPC.FLOW_LINE_ACCOUNTS_OFF_GET, () => getLineAccountsOff());

  ipcMain.handle(IPC.FLOW_SETUP_BLOCKERS, (_event, skills: unknown) => setupBlockersFor(skills));

  ipcMain.handle(IPC.FLOW_EXPORT, async (_event, flow: FlowDefinition) => {
    try {
      const safeName = buildSafeFileNameFromTitle(flow.name || 'flow');
      const defaultPath = path.join(app.getPath('documents'), `${safeName}.json`);
      const result = await showSaveDialogForWin(ctx.getMainWin(), {
        defaultPath,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return false;
      const payload = buildFlowExportPayload(flow);
      await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2), 'utf-8');
      return true;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'unknown export error';
      sendLog(`⚠️ Failed to export flow: ${message}`);
      return false;
    }
  });

  ipcMain.handle(IPC.FLOW_EXPORT_RESULT, async (_event, payload: { content: string; defaultFileName: string }) => {
    try {
      const rawName = buildSafeFileNameFromTitle(payload?.defaultFileName || 'flow-result');
      const fileName = rawName.toLowerCase().endsWith('.md') ? rawName : `${rawName}.md`;
      const defaultPath = path.join(app.getPath('documents'), fileName);
      const result = await showSaveDialogForWin(ctx.getMainWin(), {
        defaultPath,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (result.canceled || !result.filePath) return false;
      await fs.writeFile(result.filePath, payload?.content ?? '', 'utf-8');
      return true;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'unknown export error';
      sendLog(`⚠️ Failed to export flow result: ${message}`);
      return false;
    }
  });

  ipcMain.handle(IPC.SCRAPER_PICK_SELECTOR, async (_event, args: ScraperPickRequest) => {
    try {
      return await pickSelector(args);
    } catch (err: unknown) {
      sendLog(`⚠️ [Flow] Selector picker failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  });

  registerCheckpointHandlers('rss', IPC.RSS_HAS_CHECKPOINT, IPC.RSS_CLEAR_CHECKPOINT, 'RSS');
  registerCheckpointHandlers('scraper', IPC.SCRAPER_HAS_CHECKPOINT, IPC.SCRAPER_CLEAR_CHECKPOINT, 'Scraper');
  registerCheckpointHandlers('youtube_subs', IPC.YT_SUBS_HAS_CHECKPOINT, IPC.YT_SUBS_CLEAR_CHECKPOINT, 'YT Subs');
  registerCheckpointHandlers('x_posts', IPC.X_POSTS_HAS_CHECKPOINT, IPC.X_POSTS_CLEAR_CHECKPOINT, 'X Posts');
  registerCheckpointHandlers('ptt_board', IPC.PTT_BOARD_HAS_CHECKPOINT, IPC.PTT_BOARD_CLEAR_CHECKPOINT, 'PTT Board');
  registerCheckpointHandlers('line_read', IPC.LINE_READ_HAS_CHECKPOINT, IPC.LINE_READ_CLEAR_CHECKPOINT, 'LINE read');
}
