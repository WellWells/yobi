import * as path from 'node:path';
import { IPC } from '../../shared/types';
import type { BotPlatform, LinkAnalysisPreferences } from '../../shared/types';
import { setChatTarget } from '../chatTarget';
import { config, saveConfig } from '../config';
import { applyBuiltinCommands, applyLinkAnalysis, botRuntimeStatus } from '../ipc/settingsApply';
import { buildSettingsCatalog } from './yobiSettingsCatalog';
import { settingsEffects } from './yobiSettings';
import { setYobiPrechecks, setYobiQuestionRows } from '../flow/agent/connectors/yobiContract';
import { setYobiSendChats } from '../flow/agent/connectors/yobiSendContract';
import { loadRecipientDirectory } from '../flow/botRecipientDirectory';
import { listSkills, setSkillEnabled } from '../agentSkills/skillStore';
import { announceSkills } from '../ipc/skills';
import { lineHealth } from '../line/lineHealth';
import { shownAccountName } from '../line/lineAccountShownName';
import type { YobiSkill } from './yobiSkills';
import type { YobiLineAccount } from './yobiLine';
import { getOutputDir, getOutputMarkdownPaths, listOutputFiles, loadMarkdownHeadingAliases, readOutputFiles } from '../files';
import { logAccess } from '../flow/agent/agentAccessLog';
import { agentReadFilter } from '../flow/agent/agentSandbox';
import { resetFlowMetrics } from '../flowMetrics';
import { previewSchedule } from '../flow/schedulePreview';
import { describeSchedule } from '../../shared/flowScheduleSummary';
import { getEnCache, t } from '../i18n';
import { relaunchApp, sendLog, sendToRenderer } from '../helpers';
import { modelChoices } from '../modelChoices';
import { moveToTrash, restoreTrashed } from '../ipc/conversationTrash';
import { listTrash } from '../conversationTrash';
import { connectInProcess, ToolError, type InProcessConnection } from '../mcp/inProcessServer';
import { resetMetrics } from '../metrics';
import { getAppVersion } from '../appVersion';
import { testByokKeys } from '../byokKeyTest';
import { currentWebCaller } from '../webClient/webCaller';
import { checkForUpdates, installUpdate, updateState } from '../updater';
import { getYobiControlHost, type YobiControlHost } from './yobiControlHost';
import { deletedRows, restoredRows } from './yobiConversationList';
import { createYobiMcpServer, yobiPrechecks, type ModelTarget, type YobiControlDeps } from './yobiMcpServer';

const BOT_TARGETS: Readonly<Partial<Record<ModelTarget, BotPlatform>>> = {
  telegram: 'telegram',
  line: 'line',
  line_pc: 'lineSelf',
  discord: 'discord',
  slack: 'slack',
};

const ANALYSIS_FIELD_OF: Readonly<Partial<Record<ModelTarget, keyof LinkAnalysisPreferences>>> = {
  maps_analysis: 'mapsTargetUrl',
  article_analysis: 'articleTargetUrl',
  sticker_emoji: 'stickerEmojiTargetUrl',
};

const IDLE_POLL_MS = 2_000;
const IDLE_GRACE_MS = 3_000;
const IDLE_WAIT_MAX_MS = 10 * 60_000;

let restartScheduled = false;

function host(): YobiControlHost {
  const live = getYobiControlHost();
  if (!live) throw new ToolError('not_ready', 'Yobi is still starting. Try again in a moment.');
  return live;
}

function whenIdle(reason: string, action: () => void): void {
  if (restartScheduled) return;
  restartScheduled = true;
  const startedAt = Date.now();
  sendLog(`🔄 ${reason} once running tasks finish`);
  const tick = (): void => {
    const busy = (getYobiControlHost()?.queueSize() ?? 0) > 0;
    if (busy && Date.now() - startedAt < IDLE_WAIT_MAX_MS) {
      setTimeout(tick, IDLE_POLL_MS).unref?.();
      return;
    }
    setTimeout(action, IDLE_GRACE_MS).unref?.();
  };
  setTimeout(tick, IDLE_POLL_MS).unref?.();
}

function modelSettings(): Partial<Record<ModelTarget, string>> {
  const settings: Partial<Record<ModelTarget, string>> = {
    chat: config.targetUrl,
    flow_build: config.flowGenerateUrl,
    maps_analysis: config.linkAnalysis?.mapsTargetUrl ?? '',
    article_analysis: config.linkAnalysis?.articleTargetUrl ?? '',
    sticker_emoji: config.linkAnalysis?.stickerEmojiTargetUrl ?? '',
    search_command: config.builtinCommands.search.targetUrl,
  };
  for (const [target, platform] of Object.entries(BOT_TARGETS)) {
    const direct = config[platform]?.llmDirect;
    if (direct) settings[target as ModelTarget] = direct.targetUrl;
  }
  return settings;
}

function setModel(target: ModelTarget, url: string): void {
  if (target === 'chat') {
    setChatTarget(url);
    currentWebCaller()?.toPage?.(IPC.AI_URL_CHANGED, [url, true]);
    return;
  }
  const analysisField = ANALYSIS_FIELD_OF[target];
  if (target === 'flow_build') {
    config.flowGenerateUrl = url;
    saveConfig({ flowGenerateUrl: url });
  } else if (target === 'search_command') {
    void applyBuiltinCommands({ ...config.builtinCommands, search: { ...config.builtinCommands.search, targetUrl: url } });
    sendToRenderer(IPC.SETTINGS_CHANGED);
  } else if (analysisField) {
    applyLinkAnalysis({ ...config.linkAnalysis, [analysisField]: url });
    sendToRenderer(IPC.SETTINGS_CHANGED);
  } else {
    const platform = BOT_TARGETS[target];
    if (!platform) return;
    config[platform].llmDirect = { targetUrl: url };
    saveConfig({ [platform]: config[platform] });
    sendToRenderer(IPC.SETTINGS_CHANGED);
  }
  sendLog(`🌐 Default model of ${target} set from the Yobi connector`);
}

async function lineStates(): Promise<YobiLineAccount[] | null> {
  if (!config.lineReaderEnabled) return null;
  const { getSharedLineAccounts, linePcStaleSince } = await import('../line/sharedService');
  const registry = getSharedLineAccounts();
  const accounts = await registry.list();
  const rows = await lineHealth({
    list: async () => accounts,
    follows: () => registry.follows(),
    status: (id) => registry.service(id).status(),
    pcStaleSince: linePcStaleSince,
    now: Date.now,
  });
  return rows.map((row, i) => ({ ...row, name: shownAccountName(accounts[i]) }));
}

async function skills(): Promise<YobiSkill[]> {
  return (await listSkills()).map(({ name, description, enabled, bundled }) => ({
    name, description, enabled, installed: bundled?.installed ?? true, builtIn: bundled !== undefined,
  }));
}

const deps: YobiControlDeps = {
  lineStates,
  syncLine: async (id) => {
    const { getSharedLineAccounts } = await import('../line/sharedService');
    const { result } = await getSharedLineAccounts().sync({ account: id });
    return { messages: result?.messages ?? 0 };
  },
  skills,
  setSkillEnabled: async (name, enabled) => {
    const changed = await setSkillEnabled(name, enabled);
    if (changed) sendLog(`🧩 [Skills] "${name}" ${enabled ? 'enabled' : 'disabled'} from the Yobi connector`);
    return changed;
  },
  skillsChanged: announceSkills,
  now: () => new Date(),
  version: getAppVersion,
  listFlows: () => host().listFlows(),
  nextRuns: (trigger, count) => previewSchedule(trigger, count).runs,
  describeSchedule: (trigger) => describeSchedule(trigger, (key) => t(getEnCache(), key)),
  setFlowsEnabled: (ids, enabled) => host().setFlowsEnabled(ids, enabled),
  bots: () => Object.entries(BOT_TARGETS).map(([name, platform]) => ({
    name, enabled: config[platform].enabled, status: botRuntimeStatus(platform),
  })),
  modelChoices,
  modelSettings,
  setModel,
  listConversations: async () => {
    const dir = await getOutputDir();
    return (await listOutputFiles()).map((file) => ({ ...file, id: path.relative(dir, file.path).split(path.sep).join('/') }));
  },
  trashConversations: async (files) => {
    const result = await moveToTrash(files.map((file) => file.path));
    return { moved: result.trashIds.length, failed: result.failed.length, busy: result.busy.length };
  },
  conversationFiles: async () => {
    const dir = await getOutputDir();
    const saved = await getOutputMarkdownPaths(dir);
    const mayRead = await agentReadFilter();
    const open = mayRead ? await Promise.all(saved.map(async (file) => await mayRead(file) === 'allowed')) : null;
    const readable = open ? saved.filter((_, i) => open[i]) : saved;
    const withheld = saved.length - readable.length;
    if (withheld > 0) logAccess('filter', 'restricted', { target: dir, count: withheld });
    const files = await readOutputFiles(readable);
    return { files, withheld, unreadable: readable.length - files.length };
  },
  headingAliases: loadMarkdownHeadingAliases,
  listTrashed: listTrash,
  restoreTrashed: async (ids) => (await restoreTrashed(ids)).length,
  updateState,
  checkForUpdates: async () => {
    await checkForUpdates();
  },
  scheduleInstall: () => {
    if (updateState().state !== 'downloaded') return false;
    whenIdle('Installing the update', () => {
      if (!installUpdate()) restartScheduled = false;
    });
    return true;
  },
  scheduleRestart: () => whenIdle('Restarting Yobi', () => relaunchApp('Yobi connector')),
  resetStatistics: () => {
    sendLog('📊 Usage statistics cleared (Yobi connector)');
    resetFlowMetrics();
    resetMetrics();
  },
  queueSize: () => getYobiControlHost()?.queueSize() ?? 0,
  apiKeys: () => config.byokInstances.map(({ id, name, model }) => ({ id, name, model })),
  testApiKeys: async (ids) => {
    const results = await testByokKeys(ids);
    sendLog(`🔑 API keys tested from the Yobi connector: ${results.filter((result) => result.outcome.ok).length}/${results.length} working`);
    return results.map(({ id, name, model, outcome }) => ({ id, name, model, ok: outcome.ok, ...(outcome.ok ? {} : { error: outcome.error }) }));
  },
  sendChats: () => loadRecipientDirectory(),
  botStatus: botRuntimeStatus,
  ready: (platform) => host().botReady(platform),
  sendToChat: async (platform, chatId, text, signal) => {
    await host().sendToChat(platform, chatId, text, signal);
    sendLog(`📨 The ${platform} bot sent a message the agent wrote (${text.length} characters)`);
  },
  settingsCatalog: buildSettingsCatalog,
  settingsChanged: (ids) => {
    sendLog(`⚙️ Settings changed from the Yobi connector: ${ids.join(', ')}`);
    sendToRenderer(IPC.SETTINGS_CHANGED);
  },
};

export async function connectYobiMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  setYobiPrechecks(yobiPrechecks(deps));
  setYobiSendChats(deps.sendChats);
  setYobiQuestionRows({
    yobi_set_settings: async (args) => settingsEffects(await buildSettingsCatalog(), args),
    yobi_delete_conversations: (args, caller) => deletedRows(deps, args, caller),
    yobi_restore_conversations: (args, caller) => restoredRows(deps, args, caller),
  });
  return connectInProcess(createYobiMcpServer(deps), clientName, clientVersion);
}
