import type {
  SystemEvent,
  FlowBuildEvent,
  FlowBuildOutcome,
  FlowDefinition,
  FlowExecutionEvent,
  FlowExecutionLog,
  FlowExecutionResult,
  QueueTaskItem,
} from '../../shared/types';
import { withPromptLanguage } from '../../shared/promptLanguage';
import { normalizeStoryStyle, storyPrompt } from '../../shared/storyPrompts';
import { BOT_RUN_KEY, INTERACTIVE_RUN_KEY, PUBLIC_WEB_RUN_KEY, SCRATCH_RUN_KEY, SIGNED_IN_RUN_KEY, SIGNED_IN_SITES_RUN_KEY, executeFlow } from './executor';
import { signInMarkForRun } from '../botPermissions/signedInReads';
import { closeRunPages } from './skills/browserPages';
import { runFlowBuild } from './flowBuild';
import { runFlowEdit } from './flowEdit';
import type { FlowEditOutcome } from './flowEdit';
import { sendBuildEvent } from './flowBuildBroadcast';
import type { FlowClarification } from '../../shared/flowSkillSchema';
import type { FlowExecutorDeps, KeptFlowIds } from './types';
import { withClipboardHidden } from '../clipboardPrivacy';
import { getWorkerAttention, sendLog, sendToRenderer } from '../helpers';
import { config } from '../config';
import { buildBuiltinWithAnalysisTarget } from '../linkAnalysis';
import { getLangCache, localizeUserFacingError, t } from '../i18n';
import { classifyFailure, recordTaskOutcome } from '../metrics';
import { pruneFlowMetrics } from '../flowMetrics';
import { recordFlowRun } from '../flowMeter';
import { runInMetricDomain } from '../llmMeter';
import { publicWebOnlyIf } from '../net/publicWebScope';
import { IPC, BOT_COMMAND_RE } from '../../shared/types';
import { builtinById, isBuiltinFlowId } from '../../shared/builtinFlows';
import type { BuiltinBuildContext } from '../../shared/builtinFlows';
import { normalizeCronTrigger, onceDueAt, resolveScheduleMode, shouldNormalizeCronTrigger } from '../../shared/flowSchedule';
import { cloneFlowVariables, missingRequiredVariables, sanitizeFlowVariables } from '../../shared/flowVariables';
import { createEntityId, flowsFileUnread, loadFlowsFromDisk, saveFlowsToDisk } from './flowPersistence';
import { pruneOrphanCheckpoints } from './checkpoint';
import { deleteFlowMemory } from './flowMemory';
import {
  deleteFlowVersions,
  getFlowVersion,
  listFlowVersionRecords,
  recordFlowSave,
  resetFlowVersionCache,
  restoredFlowFrom,
  versionedStepIds,
  viewFlowVersions,
} from './flowVersions';
import { sameFlowContent } from '../../shared/flowVersions';
import type { FlowSaveOrigin, FlowVersionRestoreResult, FlowVersionView } from '../../shared/flowVersions';
import { FlowTriggerRegistry } from './flowTriggers';
import type { TriggerFire } from './flowTriggers';
import { FailureStreaks, notifyOnceInterrupted, notifyRunOutcome } from './runNotices';
import { shouldDeleteAfterRun } from '../../shared/flowDeleteAfterRun';
import { FILE_TRIGGER_NAME_VAR } from '../../shared/flowFileTrigger';
import { flushScheduleState, loadScheduleState, patchTriggerState, pruneScheduleState } from './scheduleState';
import { FlowQueue, QUEUE_CANCELLED } from './flowQueue';
import { Mutex, llmLane } from './lanes';
import { conversationPathKey } from '../conversationPaths';
import { currentWebCaller } from '../webClient/webCaller';
import { browserRuns, switchedOnHereOnly, versionReachesOut } from '../webClient/webGuards';
import { launchedByRelaunch } from '../relaunchFlag';
import { botCommandAccessMode, normalizeAllowedUserIds, readsOwnerData } from '../../shared/botCommandAccess';
import type { BotCommandAccessMode } from '../../shared/botCommandAccess';
import type { StepProgress } from '../../shared/stepProgress';

export function builtinBuildContext(): BuiltinBuildContext {
  const strings = getLangCache();
  return {
    t: (key, vars) => t(strings, key, vars),
    locale: config.locale,
    summaryTemplate: (story) => {
      const style = normalizeStoryStyle(config.storyStyle);
      const template = story && style !== 'video' ? storyPrompt(style) : config.youtubePrompt.trim() || strings['youtube.prompt.default'] || '';
      return withPromptLanguage(template, config.locale);
    },
  };
}

async function withRunMarks(context: Record<string, string>, botRun: boolean): Promise<Record<string, string>> {
  const { use, sites, ownerRun } = await signInMarkForRun(botRun, context);
  const scoped = ownerRun ? context : { ...context, [PUBLIC_WEB_RUN_KEY]: '1' };
  if (use === 'none') return scoped;
  const marked = { ...scoped, [SIGNED_IN_RUN_KEY]: use };
  return sites.length ? { ...marked, [SIGNED_IN_SITES_RUN_KEY]: sites.join(',') } : marked;
}

export interface FlowBotCommandDef {
  flowId: string;
  command: string;
  description: string;
  inputVariable: string;
  access: BotCommandAccessMode;
  allowedUserIds: string[];
}

type FlowExecutionSource = 'ui' | 'bot' | 'system' | 'chat';

interface QueuedRunOptions {
  fire?: TriggerFire;
  onStepProgress?: (progress: StepProgress) => void;
  stopSignal?: AbortSignal;
  runInputs?: Record<string, string>;
  stillWanted?: () => boolean;
  refused?: () => Promise<string | null>;
}

const ALREADY_RUNNING = 'Flow is already running';
const NO_LONGER_WANTED = 'No longer wanted';

export class FlowManager {
  private flows: FlowDefinition[] = [];
  private deps: FlowExecutorDeps;
  private _running = new Set<string>();
  private _runEndWaiters = new Map<string, Array<() => void>>();
  private _abortControllers = new Map<string, AbortController>();
  private _onBotCommandsChanged: (() => void) | null = null;
  private replaced = new Map<string, number>();
  private replacing: Promise<unknown> | null = null;
  private readonly changes = new Mutex();
  private triggers = new FlowTriggerRegistry((flowId, extraContext, fire) => {
    if (fire?.systemEvent && !this.admitSystemFire(flowId, fire.systemEvent)) return;
    if (fire?.file) return this.runForFile(flowId, extraContext, fire, fire.file);
    if (fire?.message) return this.runForMessages(flowId, extraContext, fire, fire.message);
    const result = this.runWhileOn(flowId, extraContext, fire);
    const onceKey = fire?.onceKey;
    if (onceKey) void result.finally(() => patchTriggerState(onceKey, { onceUnfinished: undefined }));
    return result;
  }, (flowIds) => sendToRenderer(IPC.FLOW_WATCH_MISSING, flowIds));
  private queue = new FlowQueue();
  private failureStreaks = new FailureStreaks();

  constructor(deps: FlowExecutorDeps, private readonly keptElsewhere: () => Promise<KeptFlowIds | null> = async () => ({ flowIds: [], stepIds: [] })) {
    this.deps = deps;
  }

  async init(): Promise<void> {
    const loadedFlows = await loadFlowsFromDisk();
    this.flows = loadedFlows.map((flow) => this.normalizeFlow(flow));
    if (JSON.stringify(this.flows) !== JSON.stringify(loadedFlows)) {
      await saveFlowsToDisk(this.flows);
    }
    await loadScheduleState();
    const elsewhere = flowsFileUnread() ? null : await this.keptElsewhere();
    if (elsewhere) pruneScheduleState([...this.flows.map((flow) => flow.id), ...elsewhere.flowIds]);
    this.triggers.registerAll(this.flows);
    for (const flow of this.triggers.takeInterruptedOnce()) notifyOnceInterrupted(flow);
    if (launchedByRelaunch()) sendLog('📋 [Flow] Yobi restarted itself — startup triggers skipped');
    else this.triggers.fireStartup();
    if (this.flows.length > 0) void this.pruneFlowData();
    sendLog(`📋 [Flow] Loaded ${this.flows.length} flow(s)`);
  }

  shutdown(): void {
    this.triggers.unregisterAll(this.flows);
    flushScheduleState();
    sendLog('🛑 [Flow] Shut down — all triggers unregistered');
  }

  private pruneFlowData(): Promise<void> {
    return this.changes.runExclusive(async () => {
      const [versioned, elsewhere] = await Promise.all([versionedStepIds(), this.keptElsewhere()]);
      if (!elsewhere) return;
      const activeStepIds = new Set([...versioned, ...elsewhere.stepIds, ...this.flows.flatMap((flow) => flow.steps.map((step) => step.id))]);
      pruneFlowMetrics(new Set([...this.flows.map((flow) => flow.id), ...elsewhere.flowIds]), activeStepIds);
      await pruneOrphanCheckpoints(activeStepIds);
    }).catch((err: unknown) => {
      sendLog(`⚠️ [Flow] Could not clear what belonged to deleted flows: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async put(next: FlowDefinition[]): Promise<void> {
    await saveFlowsToDisk(next);
    const before = this.flows;
    this.flows = next;
    const had = new Set(before);
    const has = new Set(next);
    for (const flow of before) if (!has.has(flow)) this.triggers.unregister(flow);
    for (const flow of next) if (!had.has(flow) && flow.enabled) this.triggers.register(flow);
  }

  replaceAll(flows: readonly FlowDefinition[]): Promise<void> {
    return this.changes.runExclusive(async () => {
      const outgoing = this.flows;
      this.releaseTriggers();
      this.flows = flows.map((flow) => this.normalizeFlow(flow));
      const written = saveFlowsToDisk(this.flows);
      this.replacing = written.catch(() => undefined);
      try {
        await written;
        this.cancelQueuedForChanged(outgoing);
      } catch (err: unknown) {
        this.releaseTriggers();
        this.flows = outgoing;
        this.triggers.registerAll(outgoing);
        throw err;
      } finally {
        this.replacing = null;
      }
    });
  }

  releaseTriggers(): void {
    this.triggers.unregisterAll(this.flows);
  }

  resume(): void {
    resetFlowVersionCache();
    this.releaseTriggers();
    this.triggers.registerAll(this.flows);
    this._onBotCommandsChanged?.();
    sendLog(`📋 [Flow] ${this.flows.length} restored flow(s) in place`);
  }

  private cancelQueuedForChanged(outgoing: readonly FlowDefinition[]): void {
    for (const flow of outgoing) {
      const now = this.flows.find((f) => f.id === flow.id);
      if (now && now.enabled === flow.enabled && sameFlowContent(now, flow)) continue;
      this.replaced.set(flow.id, (this.replaced.get(flow.id) ?? 0) + 1);
      if (this.queue.cancelQueuedForFlow(flow.id)) sendLog(`⏹️ [Flow] "${flow.name}" was replaced — its waiting run is not carried out`);
    }
  }

  getAll(): FlowDefinition[] {
    return this.flows;
  }

  getWatchMissing(): string[] {
    return this.triggers.watchMissingFlowIds();
  }

  getExecutorDeps(): FlowExecutorDeps {
    return this.deps;
  }

  getBotCommands(): FlowBotCommandDef[] {
    const seen = new Set<string>();
    const commands: FlowBotCommandDef[] = [];
    for (const f of this.flows) {
      if (!f.enabled) continue;
      for (const trigger of [f.trigger, ...(f.extraTriggers ?? [])]) {
        if (trigger.type !== 'bot') continue;
        const command = (trigger.botCommand ?? '').toLowerCase().trim();
        if (!command) continue;
        if (!BOT_COMMAND_RE.test(command)) {
          sendLog(`⚠️ [Flow] Bot command "/${command}" is invalid (must start with a letter, ≤32 chars, a–z/0–9/_) — skipping "${f.name}"`);
          continue;
        }
        if (seen.has(command)) {
          sendLog(`⚠️ [Flow] Bot command "/${command}" is used more than once — keeping the first, skipping "${f.name}"`);
          continue;
        }
        seen.add(command);
        commands.push({
          flowId: f.id,
          command,
          description: trigger.botCommandDescription ?? '',
          inputVariable: trigger.botInputVariable?.trim() || 'input',
          access: botCommandAccessMode(trigger.botAccess, trigger.botAllowedUserIds, readsOwnerData(f.steps)),
          allowedUserIds: normalizeAllowedUserIds(trigger.botAllowedUserIds),
        });
      }
    }
    return commands;
  }

  private flowHasBotTrigger(flow: FlowDefinition): boolean {
    return [flow.trigger, ...(flow.extraTriggers ?? [])].some((t) => t.type === 'bot');
  }

  getChatCommandInfo(flowId: string, command?: string): { command: string; inputVariable: string } | null {
    const flow = this.flows.find((f) => f.id === flowId);
    if (!flow) return null;
    const triggers = [flow.trigger, ...(flow.extraTriggers ?? [])].filter((t) => t.type === 'chat');
    if (triggers.length === 0) return null;
    const wanted = (command ?? '').toLowerCase().trim();
    const trigger = (wanted && triggers.find((t) => (t.chatCommand ?? '').toLowerCase().trim() === wanted)) || triggers[0];
    return {
      command: (trigger.chatCommand ?? '').toLowerCase().trim(),
      inputVariable: trigger.chatInputVariable?.trim() || 'input',
    };
  }

  private gateEnabled(flow: FlowDefinition): FlowDefinition {
    if (!flow.enabled) return flow;
    const missing = missingRequiredVariables(flow);
    if (missing.length === 0) return flow;
    const names = missing.map((v) => v.label || v.key).join(', ');
    sendLog(`🚫 [Flow] Flow "${flow.name}" cannot be enabled — missing required settings: ${names}`);
    return { ...flow, enabled: false };
  }

  save(flow: FlowDefinition, origin: FlowSaveOrigin = { source: 'user' }): Promise<FlowDefinition> {
    return this.change(flow.id, () => flow, origin);
  }

  async change<T extends FlowDefinition | null>(
    flowId: string,
    make: (current: FlowDefinition | undefined) => T | Promise<T>,
    origin: FlowSaveOrigin,
  ): Promise<T> {
    const done = await this.changes.runExclusive(async () => {
      const replaced = this.flows.find((f) => f.id === flowId);
      const wanted = await make(replaced);
      if (!wanted) return null;
      const now = new Date().toISOString();
      const saved: FlowDefinition = { ...this.gateEnabled(this.normalizeFlow(wanted)), updatedAt: now };
      if (!replaced) saved.createdAt ||= now;
      await this.put(replaced ? this.flows.map((f) => (f === replaced ? saved : f)) : [...this.flows, saved]);
      await recordFlowSave(replaced, saved, origin);
      return { previous: replaced, saved };
    });
    if (!done) return null as T;
    const { previous, saved: normalizedFlow } = done;
    if (previous && (previous.enabled !== normalizedFlow.enabled || !sameFlowContent(previous, normalizedFlow))) {
      this.failureStreaks.clear(flowId);
    }

    if (this.flowHasBotTrigger(normalizedFlow) || (previous && this.flowHasBotTrigger(previous))) {
      this._onBotCommandsChanged?.();
    }

    void this.pruneFlowData();
    return normalizedFlow as T;
  }

  async listVersions(flowId: string): Promise<FlowVersionView[] | null> {
    const current = this.flows.find((f) => f.id === flowId);
    if (!current) return null;
    return viewFlowVersions(await listFlowVersionRecords(flowId), current);
  }

  async restoreVersion(flowId: string, vid: string): Promise<FlowVersionRestoreResult> {
    const version = await getFlowVersion(flowId, vid);
    if (!version) return { ok: false, reason: 'missing' };
    let paused = false;
    const saved = await this.change(flowId, async (current) => {
      if (!current) return null;
      const restored = restoredFlowFrom(current, version.flow);
      if (currentWebCaller() && await versionReachesOut(current, restored.flow)) throw new Error(t(getLangCache(), 'web.refused.here'));
      paused = restored.paused;
      return restored.flow;
    }, { source: 'restore', restoredFrom: vid });
    if (!saved) return { ok: false, reason: 'missing' };
    sendToRenderer(IPC.FLOW_UPDATED, saved);
    sendLog(`🕘 [Flow] "${saved.name}" restored to an earlier version${paused ? ', switched off for review' : ''}`);
    return { ok: true, flow: saved, paused };
  }

  delete(flowId: string): Promise<boolean> {
    return this.deleteMany([flowId]);
  }

  async deleteMany(flowIds: string[], only: (flow: FlowDefinition) => boolean = () => true): Promise<boolean> {
    const idSet = new Set(flowIds);
    const removed = await this.changes.runExclusive(async () => {
      const going = this.flows.filter((f) => idSet.has(f.id) && only(f));
      if (going.length === 0) return going;
      await this.put(this.flows.filter((f) => !going.includes(f)));
      await deleteFlowMemory(going.map((f) => f.id), this.flows.map((f) => f.id));
      await deleteFlowVersions(going.map((f) => f.id));
      return going;
    });
    if (removed.length === 0) return false;
    if (removed.some((flow) => this.flowHasBotTrigger(flow))) {
      this._onBotCommandsChanged?.();
    }
    void this.pruneFlowData();
    return true;
  }

  async setEnabledMany(flowIds: string[], enabled: boolean): Promise<FlowDefinition[]> {
    const idSet = new Set(flowIds);
    const switched = await this.changes.runExclusive(async () => {
      if (enabled && currentWebCaller()) {
        for (const flow of this.flows) {
          if (idSet.has(flow.id) && await switchedOnHereOnly(flow)) throw new Error(t(getLangCache(), 'web.refused.here'));
        }
      }
      const changed: FlowDefinition[] = [];
      const next = this.flows.map((flow) => {
        if (!idSet.has(flow.id) || flow.enabled === enabled) return flow;
        const wanted = this.gateEnabled({ ...flow, enabled, updatedAt: new Date().toISOString() });
        if (wanted.enabled !== enabled) return flow;
        changed.push(wanted);
        return wanted;
      });
      if (changed.length > 0) await this.put(next);
      return changed;
    });
    for (const flow of switched) this.failureStreaks.clear(flow.id);
    if (switched.some((flow) => this.flowHasBotTrigger(flow))) {
      this._onBotCommandsChanged?.();
    }
    return this.flows;
  }

  duplicate(flowId: string): Promise<FlowDefinition | null> {
    return this.changes.runExclusive(async () => {
      const source = this.flows.find((f) => f.id === flowId);
      if (!source) return null;
      const duplicated = this.copyOf(source);
      await this.put(this.flows.flatMap((flow) => (flow === source ? [flow, duplicated] : [flow])));
      return duplicated;
    });
  }

  private copyOf(source: FlowDefinition): FlowDefinition {
    return {
      ...source,
      id: createEntityId(),
      enabled: false,
      trigger: {
        ...source.trigger,
        weekdays: source.trigger.weekdays ? [...source.trigger.weekdays] : undefined,
      },
      extraTriggers: source.extraTriggers?.map((tr) => ({
        ...tr,
        weekdays: tr.weekdays ? [...tr.weekdays] : undefined,
      })),
      variables: cloneFlowVariables(source.variables),
      steps: source.steps.map((step) => ({
        ...step,
        id: createEntityId(),
        config: { ...step.config },
      })),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  reorder(orderedIds: string[]): Promise<FlowDefinition[]> {
    return this.changes.runExclusive(async () => {
      const byId = new Map(this.flows.map((f) => [f.id, f]));
      const next: FlowDefinition[] = [];
      for (const id of orderedIds) {
        const flow = byId.get(id);
        if (flow) { next.push(flow); byId.delete(id); }
      }
      for (const flow of this.flows) {
        if (byId.has(flow.id)) next.push(flow);
      }
      await this.put(next);
      return this.flows;
    });
  }

  setQueueChangeCallback(cb: () => void): void {
    this.queue.setOnChange(cb);
  }

  setOnBotCommandsChanged(cb: () => void): void {
    this._onBotCommandsChanged = cb;
  }

  getPendingQueueItems(): QueueTaskItem[] {
    return this.queue.getPendingItems();
  }

  enqueueExternalTask<T>(
    name: string,
    run: (taskId: string) => Promise<T>,
    makeErrorResult: (err: unknown) => T,
    agentRunId?: string,
    clientToken?: string,
    conversationPath?: string,
  ): Promise<T> {
    const taskId = createEntityId();
    const conversation = conversationPath ? conversationPathKey(conversationPath) : undefined;
    return this.queue.enqueue(taskId, name, () => run(taskId), makeErrorResult, undefined, agentRunId, clientToken, 'external', conversation);
  }

  setQueueTaskProgress(taskId: string, progress: string): void {
    this.queue.setProgress(taskId, progress);
  }

  cancelQueuedTask(taskId: string): boolean {
    return this.queue.cancelQueued(taskId);
  }

  stopTask(taskId: string): boolean {
    return this.queue.stop(taskId);
  }

  private failureResult(
    flowId: string,
    error: string,
    totalSteps: number,
    displayError?: string,
  ): FlowExecutionResult {
    return {
      flowId,
      success: false,
      outputs: {},
      error,
      ...(displayError ? { displayError } : {}),
      completedSteps: 0,
      totalSteps,
      completedAt: new Date().toISOString(),
    };
  }

  flowById(flowId: string): FlowDefinition | undefined {
    const saved = this.flows.find((f) => f.id === flowId);
    if (saved) return saved;
    const builtin = builtinById(flowId);
    return builtin ? buildBuiltinWithAnalysisTarget(builtin, builtinBuildContext()) : undefined;
  }

  private notFoundResult(flowId: string): FlowExecutionResult {
    return this.failureResult(flowId, 'Flow not found', 0, t(getLangCache(), 'flow.error.notFound'));
  }

  private createQueueExecution(
    flowId: string,
    extraContext?: Record<string, string>,
    source: FlowExecutionSource = 'ui',
    { fire, onStepProgress, stopSignal, runInputs, stillWanted, refused }: QueuedRunOptions = {},
  ): { taskId: string; result: Promise<FlowExecutionResult> } {
    const flow = this.flowById(flowId);
    const taskId = createEntityId();
    if (!flow) {
      return { taskId, result: Promise.resolve(this.notFoundResult(flowId)) };
    }

    const triggers = [flow.trigger, ...(flow.extraTriggers ?? [])];
    const isBotOnly = triggers.length > 0 && triggers.every((tr) => tr.type === 'bot');
    if (isBotOnly && source !== 'bot') {
      sendLog(`🚫 [Flow] Flow "${flow.name}" requires a bot trigger — skipped (source: ${source})`);
      return {
        taskId,
        result: Promise.resolve(
          this.failureResult(
            flowId,
            'Bot trigger flows must be invoked from Telegram or LINE',
            flow.steps.length,
            t(getLangCache(), 'flow.error.botTriggerOnly'),
          ),
        ),
      };
    }

    const missing = missingRequiredVariables(flow, runInputs);
    if (missing.length > 0) {
      const names = missing.map((v) => v.label || v.key).join(', ');
      sendLog(`🚫 [Flow] Flow "${flow.name}" is missing required settings: ${names}`);
      return {
        taskId,
        result: Promise.resolve(this.failureResult(
          flowId,
          t(getLangCache(), 'flow.variables.missingRequired', { names }),
          flow.steps.length,
        )),
      };
    }

    const {
      [INTERACTIVE_RUN_KEY]: _interactive,
      [SIGNED_IN_RUN_KEY]: _signedIn,
      [SIGNED_IN_SITES_RUN_KEY]: _signedInSites,
      [BOT_RUN_KEY]: _botRun,
      [PUBLIC_WEB_RUN_KEY]: _publicWeb,
      [SCRATCH_RUN_KEY]: _scratch,
      ...givenContext
    } = extraContext ?? {};
    const callerContext = runInputs && Object.keys(runInputs).length > 0
      ? { ...givenContext, ...runInputs, [SCRATCH_RUN_KEY]: '1' }
      : givenContext;
    const runContext = source === 'chat'
      ? { ...callerContext, [INTERACTIVE_RUN_KEY]: '1' }
      : source === 'bot' ? { ...callerContext, [BOT_RUN_KEY]: '1' } : callerContext;
    const stop = new AbortController();
    const asReplaced = this.replaced.get(flowId);
    const byBrowser = currentWebCaller() !== undefined;
    const runSignal = stopSignal ? AbortSignal.any([stop.signal, stopSignal]) : stop.signal;
    const result = this.queue.enqueue(
      taskId,
      `[Flow] ${flow.name || flowId}`,
      async () => {
        const context = await withRunMarks(runContext, source === 'bot');
        for (;;) {
          while (this.replacing) await this.replacing;
          if (this.replaced.get(flowId) !== asReplaced) throw new Error(QUEUE_CANCELLED);
          const asked = this.flows.find((f) => f.id === flowId);
          const why = refused ? await refused() : byBrowser && !await browserRuns(flowId, this.flows) ? t(getLangCache(), 'web.refused.here') : null;
          if (why) return this.failureResult(flowId, 'No longer allowed', flow.steps.length, why);
          if (!this.replacing && this.flows.find((f) => f.id === flowId) === asked) break;
        }
        if (stillWanted?.() === false) return this.failureResult(flowId, NO_LONGER_WANTED, flow.steps.length);
        return this.execute(flowId, context, fire, onStepProgress, runSignal);
      },
      (err) => {
        const message = err instanceof Error ? err.message : String(err);
        if (message !== QUEUE_CANCELLED) return this.failureResult(flowId, message, flow.steps.length);
        return {
          ...this.failureResult(flowId, message, flow.steps.length, localizeUserFacingError(message, getLangCache())),
          aborted: true,
        };
      },
      flowId,
      undefined,
      undefined,
      isBuiltinFlowId(flowId) ? 'builtin' : 'shared',
      undefined,
      () => stop.abort(),
    );
    return { taskId, result };
  }

  async queueExecution(
    flowId: string,
    extraContext?: Record<string, string>,
    source: FlowExecutionSource = 'ui',
    runInputs?: Record<string, string>,
  ): Promise<FlowExecutionResult> {
    return this.createQueueExecution(flowId, extraContext, source, { runInputs }).result;
  }

  queueExecutionWithId(
    flowId: string,
    extraContext?: Record<string, string>,
    source: FlowExecutionSource = 'ui',
    onStepProgress?: QueuedRunOptions['onStepProgress'],
    stopSignal?: AbortSignal,
    runInputs?: Record<string, string>,
    refused?: QueuedRunOptions['refused'],
  ): { taskId: string; result: Promise<FlowExecutionResult> } {
    const execution = this.createQueueExecution(flowId, extraContext, source, { onStepProgress, stopSignal, runInputs, refused });
    stopSignal?.addEventListener('abort', () => { this.cancelQueuedTask(execution.taskId); }, { once: true });
    return execution;
  }

  async saveGeneratedFlow(candidate: FlowDefinition): Promise<FlowDefinition> {
    const now = new Date().toISOString();
    const saved = await this.save({
      ...candidate,
      id: createEntityId(),
      enabled: false,
      steps: candidate.steps.map((step) => ({ ...step, id: createEntityId() })),
      createdAt: now,
      updatedAt: now,
    }, { source: 'ai-build' });
    sendToRenderer(IPC.FLOW_CREATED, saved);
    return saved;
  }

  async enableFlowFromAgent(flowId: string): Promise<FlowDefinition | null> {
    if (!this.flows.some((flow) => flow.id === flowId)) return null;
    await this.setEnabledMany([flowId], true);
    const flow = this.flows.find((candidate) => candidate.id === flowId) ?? null;
    if (flow) sendToRenderer(IPC.FLOWS_CHANGED);
    return flow;
  }

  async replaceFlowFromAgent(candidate: FlowDefinition): Promise<FlowDefinition> {
    const saved = await this.change(candidate.id, (current) => {
      if (!current) throw new Error('That flow no longer exists, so the change was not saved');
      return { ...candidate, enabled: current.enabled && candidate.enabled };
    }, { source: 'ai-edit' });
    sendToRenderer(IPC.FLOW_UPDATED, saved);
    return saved;
  }

  async queueBuild(
    description: string,
    options: {
      buildId: string;
      answers?: readonly FlowClarification[];
      queueLabel?: string;
      providerUrl?: string;
    },
  ): Promise<FlowBuildOutcome> {
    const taskId = createEntityId();
    const { buildId } = options;
    const answers = options.answers ?? [];
    const emit = (event: FlowBuildEvent): void => sendBuildEvent(buildId, event, getLangCache());
    return this.queue.enqueue<FlowBuildOutcome>(
      taskId,
      `[Flow] ${options.queueLabel ?? 'AI Flow'}`,
      async () => {
        try {
          return await runFlowBuild({
            goal: description,
            deps: this.deps,
            save: (flow) => this.saveGeneratedFlow(flow),
            answers,
            askUser: answers.length === 0,
            emit,
            ...(options.providerUrl ? { providerUrl: options.providerUrl } : {}),
          });
        } finally {
          this.blankWorkerWhenIdle();
        }
      },
      (err) => {
        const error = err instanceof Error ? err.message : String(err);
        emit({ kind: 'failed', phase: 'build', error });
        return { status: 'failed', phase: 'build', error };
      },
    );
  }

  async queueEditProposal(
    taskId: string,
    draft: FlowDefinition,
    change: string,
    options: { queueLabel?: string; providerUrl?: string },
  ): Promise<FlowEditOutcome> {
    return this.queue.enqueue<FlowEditOutcome>(
      taskId,
      `[Flow] ${options.queueLabel ?? 'AI Flow'}`,
      async () => {
        try {
          return await runFlowEdit({
            flow: draft,
            change,
            deps: this.deps,
            save: async (flow) => flow,
            ...(options.providerUrl ? { providerUrl: options.providerUrl } : {}),
          });
        } finally {
          this.blankWorkerWhenIdle();
        }
      },
      (err) => ({ status: 'failed', error: err instanceof Error ? err.message : String(err) }),
    );
  }

  private blankWorkerWhenIdle(): void {
    void llmLane.runExclusive(async () => {
      if (this._running.size !== 0 || getWorkerAttention() !== 'idle') return;
      const workerWin = this.deps.getWorkerWin();
      if (workerWin && !workerWin.isDestroyed() && !workerWin.isFocusable()) {
        void workerWin.webContents.loadURL('about:blank').catch(() => { });
      }
    });
  }

  isQueuedOrRunning(flowId: string): boolean {
    return this._running.has(flowId) || this.queue.hasFlow(flowId);
  }

  abort(flowId: string): boolean {
    const removedFromQueue = this.queue.cancelQueuedForFlow(flowId);
    const controller = this._abortControllers.get(flowId);
    if (controller && !controller.signal.aborted) {
      controller.abort();
      sendLog(`⏹️ [Flow] Abort requested for running flow: ${flowId}`);
      return true;
    }
    if (removedFromQueue) {
      sendLog(`⏹️ [Flow] Removed queued flow (not yet running): ${flowId}`);
    }
    return removedFromQueue;
  }

  execute(...args: Parameters<FlowManager['executeNow']>): Promise<FlowExecutionResult> {
    return withClipboardHidden(() => this.executeNow(...args));
  }

  private async executeNow(
    flowId: string,
    extraContext?: Record<string, string>,
    fire?: TriggerFire,
    onStepProgress?: (progress: StepProgress) => void,
    stopSignal?: AbortSignal,
  ): Promise<FlowExecutionResult> {
    const flow = this.flowById(flowId);
    if (!flow) {
      return this.notFoundResult(flowId);
    }

    const runKey = isBuiltinFlowId(flowId) ? `${flowId}#${createEntityId()}` : flowId;
    if (this._running.has(runKey)) {
      return this.failureResult(
        flowId,
        ALREADY_RUNNING,
        flow.steps.length,
        t(getLangCache(), 'flow.error.alreadyRunning'),
      );
    }

    this._running.add(runKey);
    const controller = new AbortController();
    this._abortControllers.set(runKey, controller);
    const stopRun = (): void => controller.abort();
    if (stopSignal?.aborted) controller.abort();
    else stopSignal?.addEventListener('abort', stopRun, { once: true });
    const event: FlowExecutionEvent = { flowId, name: flow.name, runId: createEntityId() };
    sendToRenderer(IPC.FLOW_EXECUTION_STARTED, { ...event, steps: flow.steps } satisfies FlowExecutionEvent);
    let outcome: FlowExecutionEvent['outcome'] = 'failed';

    try {
      const onLog = (log: FlowExecutionLog): void => {
        sendToRenderer(IPC.FLOW_EXECUTION_LOG, log);
      };
      const publicWebOnly = flow.publicWebOnly === true || extraContext?.[PUBLIC_WEB_RUN_KEY] === '1';
      const result = await publicWebOnlyIf(publicWebOnly, () => runInMetricDomain(
        'flow',
        () => executeFlow(
          flow,
          onStepProgress ? { ...this.deps, onStepProgress } : this.deps,
          onLog,
          extraContext,
          controller.signal,
        ),
      ));
      outcome = result.aborted ? 'stopped' : result.success ? 'succeeded' : 'failed';
      this.recordRunMetrics(result);
      const deleted = fire?.oneTimeSchedule === true && await this.deleteAfterOneTimeRun(flowId, result, fire.scheduledFlow ?? flow);
      notifyRunOutcome(this.failureStreaks, flow, result, deleted, fire);
      return { ...result, runId: event.runId };
    } finally {
      stopSignal?.removeEventListener('abort', stopRun);
      closeRunPages(flowId);
      this._abortControllers.delete(runKey);
      this._running.delete(runKey);
      const waiters = this._runEndWaiters.get(runKey) ?? [];
      this._runEndWaiters.delete(runKey);
      for (const wake of waiters) wake();
      sendToRenderer(IPC.FLOW_EXECUTION_ENDED, { ...event, outcome } satisfies FlowExecutionEvent);
      this.blankWorkerWhenIdle();
    }
  }

  private admitSystemFire(flowId: string, event: SystemEvent): boolean {
    const name = this.flows.find((f) => f.id === flowId)?.name ?? flowId;
    if (this.isQueuedOrRunning(flowId)) {
      sendLog(`🖥️ [Flow] "${name}" is still queued or running — skipped this ${event}`);
      return false;
    }
    sendLog(`🖥️ [Flow] "${name}" started by system event: ${event}`);
    return true;
  }

  private async runWhileOn(
    flowId: string,
    extraContext: Record<string, string> | undefined,
    fire: TriggerFire | undefined,
  ): Promise<FlowExecutionResult> {
    const onNow = (): FlowDefinition | undefined => this.flows.find((flow) => flow.id === flowId && flow.enabled);
    const stillWanted = (): boolean => {
      const flow = onNow();
      return flow !== undefined && (fire?.onceDue === undefined || [flow.trigger, ...(flow.extraTriggers ?? [])].some((trigger) => (
        trigger.type === 'cron' && resolveScheduleMode(trigger) === 'once' && onceDueAt(trigger)?.getTime() === fire.onceDue
      )));
    };
    const result = await this.createQueueExecution(flowId, extraContext, 'ui', { fire, stillWanted }).result;
    if (result.error === NO_LONGER_WANTED) {
      const why = onNow() ? 'its schedule was changed' : 'was switched off';
      sendLog(`⏹️ [Flow] "${this.flowById(flowId)?.name ?? flowId}" ${why} while its run waited — not run`);
    }
    return result;
  }

  private runForFile(
    flowId: string,
    extraContext: Record<string, string> | undefined,
    fire: TriggerFire,
    stillWanted: () => boolean,
  ): Promise<FlowExecutionResult | undefined> {
    const fileName = extraContext?.[FILE_TRIGGER_NAME_VAR] ?? '';
    return this.runWhenFree(flowId, extraContext, fire, {
      stillWanted,
      waiting: `📂 [Flow] "${fileName}" waits for the run of "${this.flowById(flowId)?.name ?? flowId}" in progress`,
      dropped: `📂 [Flow] "${fileName}" waited for a flow that no longer watches for it — not run`,
    });
  }

  private runForMessages(
    flowId: string,
    extraContext: Record<string, string> | undefined,
    fire: TriggerFire,
    stillWanted: () => boolean,
  ): Promise<FlowExecutionResult | undefined> {
    const name = this.flowById(flowId)?.name ?? flowId;
    return this.runWhenFree(flowId, extraContext, fire, {
      stillWanted,
      waiting: `💬 [Flow] messages wait for the run of "${name}" in progress`,
      dropped: `💬 [Flow] messages waited for "${name}", which stopped listening to that chat — not run`,
    });
  }

  private async runWhenFree(
    flowId: string,
    extraContext: Record<string, string> | undefined,
    fire: TriggerFire,
    how: { stillWanted: () => boolean; waiting: string; dropped: string },
  ): Promise<FlowExecutionResult | undefined> {
    let told = false;
    for (;;) {
      if (this._running.has(flowId)) {
        if (!told) sendLog(how.waiting);
        told = true;
        await new Promise<void>((resolve) => {
          const list = this._runEndWaiters.get(flowId);
          if (list) list.push(resolve);
          else this._runEndWaiters.set(flowId, [resolve]);
        });
        continue;
      }
      const result = how.stillWanted()
        ? await this.createQueueExecution(flowId, extraContext, 'ui', { fire, stillWanted: how.stillWanted }).result
        : undefined;
      if (!result || result.error === NO_LONGER_WANTED) {
        sendLog(how.dropped);
        return undefined;
      }
      if (result.error !== ALREADY_RUNNING) return result;
    }
  }

  private async deleteAfterOneTimeRun(flowId: string, result: FlowExecutionResult, scheduled: FlowDefinition): Promise<boolean> {
    const deleted = await this.deleteMany([flowId], (current) => (
      shouldDeleteAfterRun(current, result) && current.enabled === scheduled.enabled && sameFlowContent(current, scheduled)
    ));
    if (!deleted) return false;
    sendToRenderer(IPC.FLOW_REMOVED, flowId);
    sendLog(`🗑️ [Flow] One-time flow "${scheduled.name}" ran and was deleted`);
    return true;
  }

  private recordRunMetrics(result: FlowExecutionResult): void {
    if (result.aborted) return;
    const outcome = result.success ? 'success' : classifyFailure(result.error);
    recordTaskOutcome('flow', outcome);
    if (isBuiltinFlowId(result.flowId)) return;
    recordFlowRun({
      flowId: result.flowId,
      outcome,
      degraded: (result.softFailures ?? 0) > 0,
      at: result.completedAt,
      message: result.success ? result.softFailureError : (result.displayError ?? result.error),
    });
  }

  private normalizeFlow(flow: FlowDefinition): FlowDefinition {
    const triggerNeedsNorm = shouldNormalizeCronTrigger(flow.trigger);
    const extra = flow.extraTriggers;
    const extraNeedsNorm = Array.isArray(extra) && extra.some(shouldNormalizeCronTrigger);
    const rawVariables = flow.variables;
    const variables = sanitizeFlowVariables(rawVariables);
    const variablesNeedNorm = rawVariables !== undefined
      && JSON.stringify(variables) !== JSON.stringify(rawVariables);

    if (!triggerNeedsNorm && !extraNeedsNorm && !variablesNeedNorm) return flow;
    const next: FlowDefinition = { ...flow };
    if (triggerNeedsNorm) next.trigger = normalizeCronTrigger(flow.trigger);
    if (extra) {
      next.extraTriggers = extra.map((t) => (shouldNormalizeCronTrigger(t) ? normalizeCronTrigger(t) : t));
    }
    if (variablesNeedNorm) next.variables = variables;
    return next;
  }
}
