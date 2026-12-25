import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { DEFAULT_FLOW_PROVIDER, PROVIDER_LABELS } from '../../shared/types';
import type { FlowDefinition, TriggerConfig } from '../../shared/types';
import { ToolError, createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { exactFlows, flowStepKinds, searchFlows } from '../flow/flowQuery';
import { inputsEntry } from '../../shared/flowRunInputs';
import { comboLabel } from '../../shared/shortcuts';
import { ALSO_NAMED, ENUM_ALIASES } from '../mcp/schemaAliases';
import { YOBI_SETTINGS_TOOLS, getSettings, planSettings, setSettings, type SettingCaller, type SettingSpec } from './yobiSettings';
import type { ModelChoice } from '../modelChoices';
import { localTime } from './localTime';
import { YOBI_API_KEY_TOOLS, testApiKeys, type YobiApiKeyDeps } from './yobiApiKeys';
import { conversationsRequest, deleteConversations, listConversations, type YobiConversationListDeps } from './yobiConversationList';
import { YOBI_CONVERSATION_SEARCH_TOOLS, searchPastConversations } from './yobiConversationSearch';
import { YOBI_LINE_TOOLS, lineStatus, lineSync, type YobiLineDeps } from './yobiLine';
import { YOBI_TRASH_TOOLS, listDeleted, planRestore, restoreDeleted, type YobiTrashDeps } from './yobiTrash';
import { YOBI_SKILL_TOOLS, listYobiSkills, planSkills, setSkillsEnabled, type YobiSkillDeps } from './yobiSkills';
import { YOBI_SEND_TOOLS, planSend, sendMessage, type YobiSendDeps } from './yobiSend';

export const YOBI_SERVER_NAME = 'Yobi Control';

export const MODEL_TARGETS = ['chat', 'flow_build', 'maps_analysis', 'article_analysis', 'sticker_emoji', 'search_command', 'telegram', 'line', 'line_pc', 'discord', 'slack'] as const;
export type ModelTarget = (typeof MODEL_TARGETS)[number];

export interface YobiUpdateState {
  current: string;
  state: string;
  version?: string;
  releaseUrl?: string;
  installsItself: boolean;
}

export type { YobiConversation } from './yobiConversationList';

export interface YobiControlDeps extends YobiApiKeyDeps, YobiConversationListDeps, YobiLineDeps, YobiSkillDeps, YobiTrashDeps, YobiSendDeps {
  version: () => string;
  listFlows: () => readonly FlowDefinition[];
  nextRuns: (trigger: TriggerConfig, count: number) => string[];
  describeSchedule: (trigger: TriggerConfig) => string;
  setFlowsEnabled: (ids: readonly string[], enabled: boolean) => Promise<string[]>;
  bots: () => Array<{ name: string; enabled: boolean; status: string | null }>;
  modelChoices: () => ModelChoice[];
  modelSettings: () => Partial<Record<ModelTarget, string>>;
  setModel: (target: ModelTarget, url: string) => void;
  updateState: () => YobiUpdateState;
  checkForUpdates: () => Promise<void>;
  scheduleInstall: () => boolean;
  scheduleRestart: () => void;
  resetStatistics: () => void;
  queueSize: () => number;
  settingsCatalog: () => Promise<SettingSpec[]>;
  settingsChanged: (ids: string[]) => void;
}

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
const DELETE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const;

const FLOWS_ARG = {
  type: 'array',
  items: { type: 'string' },
  description: 'Flow names exactly as yobi_list_flows gives them (or their ids)',
  [ALSO_NAMED]: ['flow_ids', 'ids', 'names', 'flow', 'flow_names'],
};

export const YOBI_TOOLS: Tool[] = [
  {
    name: 'yobi_overview',
    description: 'Yobi\'s own state in short: version, update status, default models, which bots are on, counts of flows and conversations, tasks running, and the names of the other yobi_ tools.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Yobi overview', ...READ },
  },
  {
    name: 'yobi_list_flows',
    description: 'List the user\'s Yobi flows: on/off, trigger, next runs (local time), kinds of step. from/to (HH:MM) keep flows that run in that time of day.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'words; only flows whose name, description or steps fit, best first', [ALSO_NAMED]: ['search', 'q', 'name'] },
        from: { type: 'string', description: 'HH:MM, local time; with to, only flows scheduled to run between them', [ALSO_NAMED]: ['start', 'after'] },
        to: { type: 'string', description: 'HH:MM, local time', [ALSO_NAMED]: ['end', 'before', 'until'] },
        enabled: { type: 'boolean', description: 'true = only flows that are on; false = only flows that are off' },
      },
    },
    annotations: { title: 'List flows', ...READ },
  },
  {
    name: 'yobi_set_flows_enabled',
    description: 'Turn Yobi flows on or off by name. List them first; the user confirms the change.',
    inputSchema: {
      type: 'object',
      properties: { flows: FLOWS_ARG, enabled: { type: 'boolean', description: 'true = on, false = off' } },
      required: ['flows', 'enabled'],
    },
    annotations: { title: 'Turn flows on or off', ...WRITE },
  },
  {
    name: 'yobi_list_models',
    description: 'The default model of Yobi\'s chat, AI flow building and each bot, and every model the user can pick.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'List models', ...READ },
  },
  {
    name: 'yobi_set_model',
    description: `Set Yobi's default model for the chat, AI flow building or a bot; model = a choice from yobi_list_models, or "default" to follow the chat (flow_build: ${PROVIDER_LABELS[DEFAULT_FLOW_PROVIDER]}).`,
    inputSchema: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          enum: [...MODEL_TARGETS],
          description: 'chat = Yobi\'s own chat; maps_analysis / article_analysis = the Google Maps review and post analysis buttons; sticker_emoji = the model that looks at a LINE or Kakao pack made into Telegram stickers and names each sticker\'s emoji (it must take pictures); search_command = the bots\' web search command; a bot platform = that bot\'s answers',
          [ENUM_ALIASES]: {
            app: 'chat', desktop: 'chat', yobi: 'chat', linepc: 'line_pc', lineself: 'line_pc', flow: 'flow_build', flows: 'flow_build', build: 'flow_build',
            maps: 'maps_analysis', map: 'maps_analysis', reviews: 'maps_analysis', article: 'article_analysis', post: 'article_analysis', posts: 'article_analysis',
            search: 'search_command', sticker: 'sticker_emoji', stickers: 'sticker_emoji', emoji: 'sticker_emoji',
          },
          [ALSO_NAMED]: ['for', 'where', 'platform'],
        },
        model: { type: 'string', description: 'A choice id or name from yobi_list_models, or "default"', [ALSO_NAMED]: ['provider', 'choice', 'name'] },
      },
      required: ['target', 'model'],
    },
    annotations: { title: 'Set the default model', ...WRITE },
  },
  {
    name: 'yobi_list_conversations',
    description: 'List Yobi\'s saved conversations, newest first, with their ids. query filters by title.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words in the title', [ALSO_NAMED]: ['search', 'title', 'keyword'] },
        older_than_days: { type: 'number', description: 'Only conversations last changed more than this many days ago' },
        limit: { type: 'number', description: 'Default 20, at most 100' },
      },
    },
    annotations: { title: 'List conversations', ...READ },
  },
  {
    name: 'yobi_delete_conversations',
    description: 'Move Yobi conversations to Recently Deleted (restorable for a while). Pass ids from yobi_list_conversations; the user confirms.',
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, description: 'Conversation ids', [ALSO_NAMED]: ['conversations', 'conversation_ids', 'files'] } },
      required: ['ids'],
    },
    annotations: { title: 'Delete conversations', ...DELETE },
  },
  ...YOBI_CONVERSATION_SEARCH_TOOLS,
  {
    name: 'yobi_check_update',
    description: 'Check now whether a newer Yobi version is out.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Check for updates', ...READ, idempotentHint: false },
  },
  {
    name: 'yobi_install_update',
    description: 'Install a downloaded Yobi update: Yobi restarts once running tasks finish. The user confirms.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Install the update', ...WRITE },
  },
  {
    name: 'yobi_restart',
    description: 'Restart Yobi once running tasks finish. The user confirms.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Restart Yobi', ...WRITE },
  },
  {
    name: 'yobi_reset_statistics',
    description: 'Clear Yobi\'s usage statistics (requests, tokens, flow runs) for good. The user confirms.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'Clear statistics', ...DELETE },
  },
  ...YOBI_SETTINGS_TOOLS,
  ...YOBI_API_KEY_TOOLS,
  ...YOBI_LINE_TOOLS,
  ...YOBI_SKILL_TOOLS,
  ...YOBI_TRASH_TOOLS,
  ...YOBI_SEND_TOOLS,
];

const RUNS_LOOKED_AT = 24 * 7;
const RUNS_SHOWN = 3;
const WEEK_MS = 7 * 24 * 60 * 60_000;

function minutesOf(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === '') return null;
  const match = typeof value === 'string' ? /^\s*(\d{1,2})[:：](\d{2})\s*$/.exec(value) : null;
  const hours = match ? Number(match[1]) : NaN;
  const minutes = match ? Number(match[2]) : NaN;
  if (!(hours >= 0 && hours <= 24 && minutes >= 0 && minutes < 60)) {
    throw new ToolError('invalid_time', `${field} must be a time of day as HH:MM, such as 06:00.`);
  }
  return Math.min(hours * 60 + minutes, 24 * 60);
}

function inWindow(date: Date, from: number, to: number): boolean {
  const at = date.getHours() * 60 + date.getMinutes();
  return from <= to ? at >= from && at <= to : at >= from || at <= to;
}

function triggerList(flow: FlowDefinition): TriggerConfig[] {
  return [flow.trigger, ...(flow.extraTriggers ?? [])].filter((trigger): trigger is TriggerConfig => Boolean(trigger));
}

function triggerName(deps: YobiControlDeps, trigger: TriggerConfig): string {
  if (trigger.type === 'bot' && trigger.botCommand) return `bot command /${trigger.botCommand}`;
  if (trigger.type === 'hotkey' && trigger.keys) return `hotkey ${comboLabel(trigger.keys, process.platform === 'darwin')}`;
  if (trigger.type !== 'cron') return trigger.type;
  const said = deps.describeSchedule(trigger).trim();
  return said ? `schedule: ${said}` : 'schedule';
}

function upcomingRuns(deps: YobiControlDeps, flow: FlowDefinition, count: number): Date[] {
  const runs = triggerList(flow)
    .filter((trigger) => trigger.type === 'cron')
    .flatMap((trigger) => {
      try {
        return deps.nextRuns(trigger, count);
      } catch {
        return [];
      }
    })
    .map((iso) => new Date(iso))
    .filter((date) => !Number.isNaN(date.getTime()));
  return runs.sort((a, b) => a.getTime() - b.getTime());
}

function listFlows(deps: YobiControlDeps, args: Record<string, unknown>): unknown {
  const from = minutesOf(args.from, 'from');
  const to = minutesOf(args.to, 'to');
  if ((from === null) !== (to === null)) throw new ToolError('invalid_time', 'Give both from and to, or neither.');
  const all = deps.listFlows();
  const wantEnabled = typeof args.enabled === 'boolean' ? args.enabled : null;
  const horizon = deps.now().getTime() + WEEK_MS;
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  const pool = query ? searchFlows(query, all) : all;
  const flows = pool.flatMap((flow) => {
    if (wantEnabled !== null && flow.enabled !== wantEnabled) return [];
    const windowed = from !== null && to !== null;
    const runs = upcomingRuns(deps, flow, windowed ? RUNS_LOOKED_AT : RUNS_SHOWN);
    const shown = windowed
      ? runs.filter((date) => date.getTime() <= horizon && inWindow(date, from, to))
      : runs;
    if (windowed && shown.length === 0) return [];
    return [{
      name: flow.name,
      id: flow.id,
      enabled: flow.enabled,
      triggers: triggerList(flow).map((trigger) => triggerName(deps, trigger)),
      ...(shown.length > 0 ? { next_runs: shown.slice(0, RUNS_SHOWN).map(localTime) } : {}),
      ...(flow.steps.length > 0 ? { steps: flowStepKinds(flow) } : {}),
      ...inputsEntry(flow),
    }];
  });
  return {
    total: all.length,
    enabled: all.filter((flow) => flow.enabled).length,
    ...(from !== null ? { window: `${String(args.from).trim()}–${String(args.to).trim()} local time, next 7 days` } : {}),
    now: localTime(deps.now()),
    flows,
    ...(flows.some((flow) => !flow.enabled) ? { note: 'next_runs of a flow that is off are when it would run once turned on.' } : {}),
  };
}

function namedFlows(deps: YobiControlDeps, raw: unknown): FlowDefinition[] {
  const wanted = (Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [])
    .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
    .map((value) => value.trim());
  if (wanted.length === 0) throw new ToolError('invalid_arguments', 'flows must name at least one flow.');
  const all = deps.listFlows();
  const picked = new Map<string, FlowDefinition>();
  for (const name of wanted) {
    const byName = exactFlows(name, all);
    if (byName.length === 0) throw new ToolError('not_found', `No flow is named "${name.slice(0, 80)}". List the flows and use a name exactly as given. A bot is not a flow: yobi_set_settings turns it on or off (bots.*).`);
    if (byName.length > 1) {
      throw new ToolError('ambiguous', `${byName.length} flows are named "${name.slice(0, 80)}". Pass their ids instead.`, { ids: byName.map((flow) => flow.id) });
    }
    picked.set(byName[0].id, byName[0]);
  }
  return [...picked.values()];
}

function flowsRequest(deps: YobiControlDeps, args: Record<string, unknown>): { enabled: boolean; flows: FlowDefinition[] } {
  if (typeof args.enabled !== 'boolean') throw new ToolError('invalid_arguments', 'enabled must be true or false.');
  return { enabled: args.enabled, flows: namedFlows(deps, args.flows) };
}

async function setFlowsEnabled(deps: YobiControlDeps, args: Record<string, unknown>): Promise<unknown> {
  const { enabled, flows } = flowsRequest(deps, args);
  const wasEnabled = new Map(flows.map((flow) => [flow.id, flow.enabled]));
  const toChange = flows.filter((flow) => flow.enabled !== enabled);
  const changed = new Set(toChange.length > 0 ? await deps.setFlowsEnabled(toChange.map((flow) => flow.id), enabled) : []);
  const result = flows.map((flow) => {
    if (wasEnabled.get(flow.id) === enabled) return { name: flow.name, result: enabled ? 'already on' : 'already off' };
    if (changed.has(flow.id)) return { name: flow.name, result: enabled ? 'turned on' : 'turned off' };
    return { name: flow.name, result: 'not turned on: it is missing required settings; the user must fill them in the flow editor' };
  });
  return { flows: result };
}

function ownDefault(target: ModelTarget): string {
  if (target === 'chat') return 'not set';
  if (target === 'flow_build') return `the default for building flows (${PROVIDER_LABELS[DEFAULT_FLOW_PROVIDER]})`;
  return 'follows the chat model';
}

function modelLabel(choices: readonly ModelChoice[], target: ModelTarget, url: string): string {
  if (!url) return ownDefault(target);
  return choices.find((choice) => choice.url === url)?.label ?? 'a model no longer available';
}

function modelSettings(deps: YobiControlDeps): Record<string, string> {
  const choices = deps.modelChoices();
  const settings = deps.modelSettings();
  const out: Record<string, string> = {};
  for (const target of MODEL_TARGETS) {
    const url = settings[target];
    if (url === undefined) continue;
    out[target] = modelLabel(choices, target, url);
  }
  return out;
}

function listModels(deps: YobiControlDeps): unknown {
  return {
    defaults: modelSettings(deps),
    choices: deps.modelChoices().map(({ id, label }) => ({ id, name: label })),
  };
}

const FOLLOW_WORDS = new Set(['default', 'follow', 'follow chat', 'none', 'app', '預設', '预设', '默认', '跟隨', '跟随']);

function modelRequest(deps: YobiControlDeps, args: Record<string, unknown>): { target: ModelTarget; url: string } {
  const target = typeof args.target === 'string' ? args.target.trim() : '';
  if (!(MODEL_TARGETS as readonly string[]).includes(target)) {
    throw new ToolError('invalid_arguments', `target must be one of: ${MODEL_TARGETS.join(', ')}.`);
  }
  const typed = typeof args.model === 'string' ? args.model.trim() : '';
  if (!typed) throw new ToolError('invalid_arguments', 'model is required.');
  const settings = deps.modelSettings();
  if (settings[target as ModelTarget] === undefined) {
    throw new ToolError('not_available', `${target} is not set up in Yobi, so it has no model to set.`);
  }
  const choices = deps.modelChoices();
  let url = '';
  if (FOLLOW_WORDS.has(typed.toLowerCase())) {
    if (target === 'chat') throw new ToolError('invalid_arguments', 'The chat needs a model of its own; pick one from the choices.');
  } else {
    const lower = typed.toLowerCase();
    const match = choices.find((choice) => choice.id.toLowerCase() === lower)
      ?? choices.find((choice) => choice.label.toLowerCase() === lower);
    if (!match) {
      throw new ToolError('not_found', `"${typed.slice(0, 80)}" is not one of the user's models.`, { choices: choices.map(({ id, label }) => ({ id, name: label })) });
    }
    url = match.url;
  }
  return { target: target as ModelTarget, url };
}

function setModel(deps: YobiControlDeps, args: Record<string, unknown>): unknown {
  const { target, url } = modelRequest(deps, args);
  const choices = deps.modelChoices();
  const before = deps.modelSettings()[target] ?? '';
  const model = modelLabel(choices, target, url);
  if (before === url) return { target, model, result: 'already set' };
  deps.setModel(target, url);
  return { target, model, previous: modelLabel(choices, target, before), result: 'set' };
}

function updateView(state: YobiUpdateState): Record<string, unknown> {
  const said: Record<string, string> = {
    unsupported: 'this copy of Yobi does not check for updates itself (a development build or the Microsoft Store edition)',
    unchecked: 'not checked yet',
    checking: 'checking now',
    latest: 'up to date',
    error: 'the last check failed (offline, or the server could not be reached)',
    available: state.installsItself ? 'a newer version is downloading' : 'a newer version is out; the user downloads it from the release page',
    downloaded: 'a newer version is downloaded and ready to install',
  };
  return {
    current_version: state.current,
    status: said[state.state] ?? state.state,
    ...(state.version ? { new_version: state.version } : {}),
    ...(state.releaseUrl ? { release_page: state.releaseUrl } : {}),
  };
}

async function checkUpdate(deps: YobiControlDeps): Promise<unknown> {
  if (deps.updateState().state !== 'unsupported') await deps.checkForUpdates();
  return updateView(deps.updateState());
}

function installUpdate(deps: YobiControlDeps): unknown {
  const state = deps.updateState();
  if (state.state !== 'downloaded' || !deps.scheduleInstall()) {
    throw new ToolError('not_ready', 'No update is downloaded and ready to install.', updateView(state));
  }
  return { result: 'scheduled', new_version: state.version ?? '', note: 'Yobi installs it and restarts once the running tasks finish; this conversation ends then.' };
}

function restart(deps: YobiControlDeps): unknown {
  deps.scheduleRestart();
  return { result: 'scheduled', note: 'Yobi restarts once the running tasks finish.' };
}

function botState({ enabled, status }: { enabled: boolean; status: string | null }): string {
  if (!enabled) return 'off';
  if (status === 'running' || status === null) return 'on';
  if (status === 'starting' || status === 'reconnecting') return `on, ${status}`;
  return 'on, but not connected: the user checks it in Settings';
}

function overview(deps: YobiControlDeps, conversations: number): unknown {
  const flows = deps.listFlows();
  return {
    version: deps.version(),
    update: updateView(deps.updateState()).status,
    default_models: modelSettings(deps),
    flows: { total: flows.length, enabled: flows.filter((flow) => flow.enabled).length },
    bots: Object.fromEntries(deps.bots().map((bot) => [bot.name, botState(bot)])),
    conversations,
    tasks_running_or_waiting: deps.queueSize(),
    tools: YOBI_TOOLS.filter((tool) => tool.name !== 'yobi_overview').map((tool) => tool.name),
  };
}

async function refusalOf(read: () => unknown): Promise<string | null> {
  try {
    await read();
    return null;
  } catch (err: unknown) {
    if (err instanceof ToolError) {
      const extra = Object.keys(err.extra).length > 0 ? ` ${JSON.stringify(err.extra)}` : '';
      return `Nothing was changed. ${err.message}${extra}`;
    }
    throw err;
  }
}

export function yobiPrechecks(deps: YobiControlDeps): Record<string, (args: Record<string, unknown>, caller: SettingCaller) => Promise<string | null>> {
  const planned = async (plan: Promise<unknown>): Promise<string | null> => {
    const result = await plan;
    return typeof result === 'string' ? result : null;
  };
  return {
    yobi_set_flows_enabled: (args) => refusalOf(() => flowsRequest(deps, args)),
    yobi_set_model: (args) => refusalOf(() => modelRequest(deps, args)),
    yobi_delete_conversations: (args) => refusalOf(() => conversationsRequest(deps, args)),
    yobi_set_settings: async (args, caller) => planSettings(await deps.settingsCatalog(), args, caller).refusal,
    yobi_restore_conversations: (args) => planned(planRestore(deps, args)),
    yobi_set_skills_enabled: (args) => planned(planSkills(deps, args)),
    yobi_send_message: (args, caller) => planned(planSend(deps, args, caller)),
  };
}

export function createYobiMcpServer(deps: YobiControlDeps): ToolServer {
  return createToolServer({
    name: YOBI_SERVER_NAME,
    tools: YOBI_TOOLS,
    dispatch: async (toolName, args, signal) => {
      switch (toolName) {
        case 'yobi_overview': return overview(deps, (await deps.listConversations()).length);
        case 'yobi_list_flows': return listFlows(deps, args);
        case 'yobi_set_flows_enabled': return setFlowsEnabled(deps, args);
        case 'yobi_list_models': return listModels(deps);
        case 'yobi_set_model': return setModel(deps, args);
        case 'yobi_list_conversations': return listConversations(deps, args);
        case 'yobi_delete_conversations': return deleteConversations(deps, args);
        case 'yobi_search_conversations': return searchPastConversations(deps, args);
        case 'yobi_check_update': return checkUpdate(deps);
        case 'yobi_install_update': return installUpdate(deps);
        case 'yobi_restart': return restart(deps);
        case 'yobi_get_settings': return getSettings(await deps.settingsCatalog(), args);
        case 'yobi_set_settings': return setSettings(await deps.settingsCatalog(), args, deps.settingsChanged);
        case 'yobi_test_api_keys': return testApiKeys(deps, args);
        case 'yobi_line_status': return lineStatus(deps);
        case 'yobi_line_sync': return lineSync(deps, args);
        case 'yobi_list_deleted_conversations': return listDeleted(deps, args);
        case 'yobi_restore_conversations': return restoreDeleted(deps, args);
        case 'yobi_list_skills': return listYobiSkills(deps);
        case 'yobi_set_skills_enabled': return setSkillsEnabled(deps, args);
        case 'yobi_send_message': return sendMessage(deps, args, signal);
        case 'yobi_reset_statistics':
          deps.resetStatistics();
          return { result: 'cleared' };
        default: throw new Error(`Unknown tool: ${toolName}`);
      }
    },
  });
}
