import { app, session } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { config, getDefaultConfig, saveConfig, unsettleChatTarget, wipeSensitiveConfig } from './config';
import { clearAllDataKeys } from './dataKeyStore';
import { clearAllAuthRecords } from './mcp/mcpTokenStore';
import { clearAllCalendars } from './calendar/calendarStore';
import { applyLaunchAtStartup, sendLog } from './helpers';
import { resetMetrics } from './metrics';
import { resetFlowMetrics } from './flowMetrics';
import { getOutputDir } from './files';
import { getFlowDataDir } from './flow';
import { HISTORY_DIR_NAME } from './history/historyPaths';
import { TRASH_DIR_NAME } from './conversationTrashPaths';
import { FOLDER_STATE_FILE } from './conversationFolderPaths';
import { NOTION_SYNC_DIR_NAME } from './notion/notionSyncStore';
import { deleteUserMemoryFiles } from './memory/memoryStore';
import { SITE_PARTITIONS } from './siteAccounts';
import { READER_PARTITIONS } from './sitePage';
import { YOUTUBE_CLEARANCE_PARTITION } from './youtubeClearance';
import { revokeAllBotPairings } from './botDirectory';
import { reloadYtdlState, ytdlJobsRoot, ytdlToolsRoot } from './youtubeDownload';
import { reloadManagedTools, toolRoot } from './managedTools';
import { MANAGED_TOOL_ROWS } from '../shared/managedTools';
import { downloadsLedgerPath } from './downloadsCache';
import { RAIL_CACHE_DIR_NAME } from './rail/railCache';
import { PTT_BOARDS_FILE } from './ptt/pttBoards';
import { LAW_DIR_NAME } from './twLaw/lawPaths';
import { KB_DIR_NAME } from './knowledge/kbPaths';
import { clearWebHostPolicy } from './net/hostPolicyStore';
import { telegramUploadSessionPath } from './telegram/mtproto/sessionPath';
import { wipeGroupChatArchive } from './telegram/groupChatArchive';
import { telegramFileIdsPath } from './telegram/fileIdCache';
import { NETFLIX_PROFILE_FOLDER } from './netflix/netflixBrowserState';
import { LINE_DIR_NAME } from './line/lineDataDir';

const FACTORY_RESET_PARTITIONS = [
  'persist:gemini',
  'persist:url-parser',
  'persist:browser-flow',
  'persist:youtube',
  YOUTUBE_CLEARANCE_PARTITION,
  'persist:gmaps',
  ...new Set([...SITE_PARTITIONS, ...READER_PARTITIONS]),
];

function getMarkerPath(): string {
  return path.join(app.getPath('userData'), 'factory-reset.pending');
}

export async function requestFactoryReset(): Promise<void> {
  await fs.writeFile(getMarkerPath(), 'pending', 'utf-8');
}

export async function applyPendingFactoryReset(): Promise<void> {
  const marker = getMarkerPath();
  if (!existsSync(marker)) return;
  sendLog('♻️ Applying scheduled factory reset on a clean boot...');

  try {
    const defaults = getDefaultConfig();
    Object.assign(config, defaults);
    saveConfig(defaults);
    unsettleChatTarget();
    wipeSensitiveConfig();
    clearAllAuthRecords();
    clearAllDataKeys();
    clearAllCalendars();
    await fs.rm(telegramUploadSessionPath(), { force: true }).catch(() => {});
    await fs.rm(telegramFileIdsPath(), { force: true }).catch(() => {});
    applyLaunchAtStartup(config.launchAtStartup, config.closeToTray);
    resetMetrics();
    resetFlowMetrics();

    await Promise.all([
      ...FACTORY_RESET_PARTITIONS.map((partition) =>
        session.fromPartition(partition).clearData().catch(() => {}),
      ),
      session.defaultSession.clearData().catch(() => {}),
    ]);

    await fs.rm(await getOutputDir(), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(getFlowDataDir(), FOLDER_STATE_FILE), { force: true }).catch(() => {});
    await fs.rm(path.join(getFlowDataDir(), 'flow-checkpoints'), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(getFlowDataDir(), HISTORY_DIR_NAME), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(getFlowDataDir(), TRASH_DIR_NAME), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(getFlowDataDir(), NOTION_SYNC_DIR_NAME), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), 'flow-memory'), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), 'agent-runs'), { recursive: true, force: true }).catch(() => {});
    await fs.rm(ytdlToolsRoot(), { recursive: true, force: true }).catch(() => {});
    await fs.rm(ytdlJobsRoot(), { recursive: true, force: true }).catch(() => {});
    reloadYtdlState();
    for (const { id } of MANAGED_TOOL_ROWS) await fs.rm(toolRoot(id), { recursive: true, force: true }).catch(() => {});
    reloadManagedTools();
    await fs.rm(downloadsLedgerPath(), { force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), 'chat-media'), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), RAIL_CACHE_DIR_NAME), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), PTT_BOARDS_FILE), { force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), LAW_DIR_NAME), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), KB_DIR_NAME), { recursive: true, force: true }).catch(() => {});
    await clearWebHostPolicy();
    await revokeAllBotPairings();
    await fs.rm(path.join(getFlowDataDir(), 'bot-conversations.json'), { force: true }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), NETFLIX_PROFILE_FOLDER), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
    await fs.rm(path.join(app.getPath('userData'), LINE_DIR_NAME), { recursive: true, force: true }).catch(() => {});
    await wipeGroupChatArchive().catch(() => {});
    await deleteUserMemoryFiles();

    sendLog('♻️ Factory reset applied — clean first-run state');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'unknown error';
    sendLog(`⚠️ Factory reset hit an error (continuing startup): ${message}`);
  } finally {
    await fs.rm(marker, { force: true }).catch(() => {});
  }
}
