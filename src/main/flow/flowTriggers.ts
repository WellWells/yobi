import { AsyncResource } from 'node:async_hooks';
import { globalShortcut } from 'electron';
import cron from 'node-cron';
import type { ScheduledTask } from 'node-cron';
import type { FlowDefinition, SystemEvent, TriggerConfig } from '../../shared/types';
import { HOTKEY_SELECTION_VAR } from '../../shared/flowReferenceCheck';
import { captureSelectedText } from '../clipboard';
import { extractTemplateVariables } from './interpolation';
import { sendLog } from '../helpers';
import { isHotkeyPaused, ownsAccelerator } from '../hotkey';
import { isRegisterableAccelerator, toAccelerator } from '../../shared/shortcuts';
import {
  isOnceExpired,
  normalizeCronTrigger,
  onceDueAt,
  resolveScheduleMode,
  shouldExecuteCronTriggerNow,
  shouldNormalizeCronTrigger,
} from '../../shared/flowSchedule';
import {
  getTriggerState,
  patchTriggerState,
  triggerStateKey,
  type TriggerRunState,
} from './scheduleState';
import { firstAllowedRunBetween, nextAllowedRuns, onceIsFirstCronMatch } from './scheduleRuns';
import { SystemTriggers } from './systemTriggers';
import { resolveSystemEvent } from '../../shared/flowSystemEvents';
import { FileTriggers, fileRunContext, nodeFileWatchFs } from './fileTriggers';
import type { FileWatchFs } from './fileTriggers';
import { MessageTriggers, setActiveMessageTriggers } from './messageTriggers';
import { MESSAGE_FILES_VAR } from '../../shared/flowMessageTrigger';

function referencesSelection(flow: FlowDefinition): boolean {
  return extractTemplateVariables(JSON.stringify(flow))
    .some((name) => name.split('.')[0].trim() === HOTKEY_SELECTION_VAR);
}

function referencesMessageFiles(flow: FlowDefinition): boolean {
  return extractTemplateVariables(JSON.stringify(flow.steps)).some((name) => name.trim() === MESSAGE_FILES_VAR);
}

export function recipientsOf(flow: FlowDefinition): string {
  const values = new Map((flow.variables ?? []).map(({ key, value }) => [`var.${key}`, value]));
  const filled = (text: string): string => text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (whole, name: string) => values.get(name) ?? whole).trim();
  return JSON.stringify(flow.steps
    .filter(({ type }) => type === 'bot' || type === 'line_send' || type === 'email_send')
    .map(({ type, config }) => [type, ...['platform', 'account', 'chatId', 'chatIds', 'to'].map((field) => filled(config[field] ?? ''))]));
}

const CATCH_UP_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000;

const CATCH_UP_DELAY_MS = 5_000;

export interface TriggerFire {
  oneTimeSchedule?: boolean;
  onceKey?: string;
  scheduledFlow?: FlowDefinition;
  onceDue?: number;
  schedule?: boolean;
  systemEvent?: SystemEvent;
  file?: () => boolean;
  message?: () => boolean;
}

export type TriggerHandler = (
  flowId: string,
  extraContext?: Record<string, string>,
  fire?: TriggerFire,
) => void | Promise<unknown>;

export class FlowTriggerRegistry {
  private cronJobs = new Map<string, ScheduledTask[]>();
  private catchUpTimers = new Map<string, NodeJS.Timeout[]>();
  private flowHotkeys = new Map<string, string[]>();
  private onTrigger: TriggerHandler;
  private system: SystemTriggers;
  private files: FileTriggers;
  private messages: MessageTriggers;
  private interruptedOnce: FlowDefinition[] = [];

  constructor(
    onTrigger: TriggerHandler,
    onWatchMissing?: (flowIds: string[]) => void,
    fileWatchFs: FileWatchFs = nodeFileWatchFs,
  ) {
    const own = new AsyncResource('FlowTriggers');
    this.onTrigger = (...fired) => own.runInAsyncScope(() => onTrigger(...fired));
    this.system = new SystemTriggers((flowId, systemEvent) => this.onTrigger(flowId, undefined, { systemEvent }));
    this.files = new FileTriggers(
      (flowId, filePath, stillWanted) => Promise.resolve(this.onTrigger(flowId, fileRunContext(filePath), { file: stillWanted })),
      onWatchMissing,
      fileWatchFs,
    );
    this.messages = new MessageTriggers((flowId, context, stillHeard) => Promise.resolve(this.onTrigger(flowId, context, { message: stillHeard })));
    setActiveMessageTriggers(this.messages);
  }

  watchMissingFlowIds(): string[] {
    return this.files.missingFlowIds();
  }

  fireStartup(): void {
    this.system.emit('startup');
  }

  registerAll(flows: FlowDefinition[]): void {
    for (const flow of flows) {
      if (flow.enabled) {
        this.register(flow, true);
      }
    }
  }

  register(flow: FlowDefinition, allowCatchUp = false): void {
    const triggers = [flow.trigger, ...(flow.extraTriggers ?? [])];
    triggers.forEach((raw, index) => {
      const trigger = shouldNormalizeCronTrigger(raw) ? normalizeCronTrigger(raw) : raw;
      if (trigger.type === 'hotkey' && trigger.keys) {
        this.registerHotkey(flow, trigger.keys);
      } else if (trigger.type === 'cron' && trigger.cronExpression) {
        this.registerCron(flow, trigger, index, allowCatchUp);
      } else if (trigger.type === 'system') {
        this.system.add(flow.id, flow.name, resolveSystemEvent(trigger.systemEvent));
      } else if (trigger.type === 'file') {
        this.files.add(flow.id, flow.name, trigger, index);
      } else if (trigger.type === 'message') {
        this.messages.add(flow.id, flow.name, trigger, referencesMessageFiles(flow), recipientsOf(flow));
      }
    });
  }

  private registerHotkey(flow: FlowDefinition, keys: string): void {
    if (!isRegisterableAccelerator(keys)) {
      sendLog(`❌ [Flow] Hotkey "${keys}" is not a valid accelerator — skipping for "${flow.name}"`);
      return;
    }
    for (const [existingFlowId, existingKeys] of this.flowHotkeys) {
      if (existingFlowId !== flow.id && existingKeys.includes(keys)) {
        sendLog(`⚠️ [Flow] Hotkey "${keys}" already used by another flow — skipping for "${flow.name}"`);
        return;
      }
    }
    if (ownsAccelerator(keys)) {
      sendLog(`⚠️ [Flow] Hotkey "${keys}" is already claimed by Yobi itself (a global hotkey or another flow) — skipping for "${flow.name}"`);
      return;
    }
    const wantsSelection = referencesSelection(flow);
    try {
      const ok = globalShortcut.register(toAccelerator(keys, process.platform === 'darwin'), () => {
        if (isHotkeyPaused()) return;
        if (!wantsSelection) {
          this.onTrigger(flow.id);
          return;
        }
        void captureSelectedText()
          .then((selection) => {
            if (!selection) {
              sendLog(`⚠️ [Flow] Hotkey "${keys}" fired with nothing selected — {{selection}} is empty for "${flow.name}"`);
            }
            this.onTrigger(flow.id, { [HOTKEY_SELECTION_VAR]: selection });
          })
          .catch((err: unknown) => {
            sendLog(`⚠️ [Flow] Could not read the selection for "${flow.name}": ${err instanceof Error ? err.message : String(err)}`);
            this.onTrigger(flow.id, { [HOTKEY_SELECTION_VAR]: '' });
          });
      });
      if (ok) {
        this.appendEntry(this.flowHotkeys, flow.id, keys);
        sendLog(`⌨️ [Flow] Hotkey "${keys}" registered for "${flow.name}"`);
      } else {
        sendLog(`❌ [Flow] Failed to register hotkey "${keys}" for "${flow.name}"`);
      }
    } catch (err) {
      sendLog(`❌ [Flow] Hotkey error for "${flow.name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private registerCron(
    flow: FlowDefinition,
    trigger: TriggerConfig,
    triggerIndex: number,
    allowCatchUp: boolean,
  ): void {
    const key = triggerStateKey(flow.id, triggerIndex);
    const mode = resolveScheduleMode(trigger);
    const saved = getTriggerState(key);

    if (mode === 'once' && !this.armOnce(flow, trigger, key, saved, allowCatchUp)) return;

    if (!trigger.cronExpression || !cron.validate(trigger.cronExpression)) {
      sendLog(`❌ [Flow] Invalid cron expression "${trigger.cronExpression ?? ''}" for "${flow.name}"`);
      return;
    }

    let task: ScheduledTask | null = null;
    const run = (): void => {
      if (shouldExecuteCronTriggerNow(trigger)) {
        this.fireSchedule(flow, trigger, mode === 'once' ? key : null);
        const firedAt = new Date().toISOString();
        patchTriggerState(key, mode === 'once' ? { lastRunAt: firedAt, onceFiredAt: firedAt, onceUnfinished: true } : { lastRunAt: firedAt });
        if (mode === 'once') void task?.stop();
      }
      if (task) this.recordNextRun(key, task, trigger);
    };

    const options = mode === 'once' && onceIsFirstCronMatch(trigger) ? { maxExecutions: 1 } : {};
    task = cron.schedule(trigger.cronExpression, run, options);
    this.appendEntry(this.cronJobs, flow.id, task);
    this.recordNextRun(key, task, trigger);

    if (allowCatchUp && mode !== 'once') this.catchUpIfMissed(flow, trigger, key, saved, task);
    sendLog(`⏰ [Flow] Cron "${trigger.cronExpression}" scheduled for "${flow.name}"`);
  }

  private armOnce(
    flow: FlowDefinition,
    trigger: TriggerConfig,
    key: string,
    saved: TriggerRunState | undefined,
    allowCatchUp: boolean,
  ): boolean {
    const due = onceDueAt(trigger)?.getTime() ?? Number.NaN;
    const firedAt = saved?.onceFiredAt ? Date.parse(saved.onceFiredAt) : Number.NaN;
    if (Number.isFinite(firedAt) && (Number.isNaN(due) || firedAt >= due)) {
      if (allowCatchUp && saved?.onceUnfinished) {
        sendLog(`⚠️ [Flow] One-time schedule for "${flow.name}" started but Yobi closed before it finished — not re-running`);
        patchTriggerState(key, { onceUnfinished: undefined });
        this.interruptedOnce.push(flow);
        return false;
      }
      sendLog(`⏰ [Flow] One-time schedule for "${flow.name}" already ran — not re-arming`);
      return false;
    }
    if (!isOnceExpired(trigger)) return true;

    const dueAt = saved?.nextRunAt ? Date.parse(saved.nextRunAt) : Number.NaN;
    const missedRecently = dueAt === due && Date.now() - dueAt <= CATCH_UP_WINDOW_MS;
    if (allowCatchUp && trigger.catchUpMissed && missedRecently) {
      this.scheduleCatchUp(flow, trigger, key, true);
    } else {
      sendLog(`⏰ [Flow] One-time schedule for "${flow.name}" is in the past — skipped`);
    }
    return false;
  }

  private catchUpIfMissed(
    flow: FlowDefinition,
    trigger: TriggerConfig,
    key: string,
    saved: TriggerRunState | undefined,
    task: ScheduledTask,
  ): void {
    if (!trigger.catchUpMissed || !saved?.nextRunAt) return;
    const recorded = Date.parse(saved.nextRunAt);
    if (!Number.isFinite(recorded)) return;
    const now = Date.now();
    if (recorded > now || now - recorded > CATCH_UP_WINDOW_MS) return;
    const dueAt = firstAllowedRunBetween(task, trigger, recorded, now);
    if (dueAt === null || dueAt >= now) return;
    this.scheduleCatchUp(flow, trigger, key, false);
  }

  private scheduleCatchUp(flow: FlowDefinition, trigger: TriggerConfig, key: string, isOnce: boolean): void {
    const timer = setTimeout(() => {
      sendLog(`⏰ [Flow] Catching up a missed run for "${flow.name}"`);
      this.fireSchedule(flow, trigger, isOnce ? key : null);
      const firedAt = new Date().toISOString();
      patchTriggerState(key, isOnce ? { lastRunAt: firedAt, onceFiredAt: firedAt, onceUnfinished: true } : { lastRunAt: firedAt });
    }, CATCH_UP_DELAY_MS);
    timer.unref?.();
    this.appendEntry(this.catchUpTimers, flow.id, timer);
  }

  private fireSchedule(flow: FlowDefinition, trigger: TriggerConfig, onceKey: string | null): void {
    this.onTrigger(flow.id, undefined, onceKey
      ? { oneTimeSchedule: true, onceKey, scheduledFlow: flow, onceDue: onceDueAt(trigger)?.getTime() }
      : { schedule: true });
  }

  takeInterruptedOnce(): FlowDefinition[] {
    const flows = this.interruptedOnce;
    this.interruptedOnce = [];
    return flows;
  }

  private recordNextRun(key: string, task: ScheduledTask, trigger: TriggerConfig): void {
    try {
      const [next] = nextAllowedRuns(task, trigger, 1);
      patchTriggerState(key, { nextRunAt: next?.toISOString() });
    } catch {
    }
  }

  private appendEntry<T>(map: Map<string, T[]>, flowId: string, entry: T): void {
    const list = map.get(flowId);
    if (list) list.push(entry);
    else map.set(flowId, [entry]);
  }

  unregister(flow: FlowDefinition): void {
    const hotkeys = this.flowHotkeys.get(flow.id);
    if (hotkeys) {
      for (const hotkey of hotkeys) {
        try { globalShortcut.unregister(toAccelerator(hotkey, process.platform === 'darwin')); } catch {}
      }
      this.flowHotkeys.delete(flow.id);
    }

    const cronJobs = this.cronJobs.get(flow.id);
    if (cronJobs) {
      for (const job of cronJobs) {
        job.stop();
        job.destroy();
      }
      this.cronJobs.delete(flow.id);
    }

    const timers = this.catchUpTimers.get(flow.id);
    if (timers) {
      for (const timer of timers) clearTimeout(timer);
      this.catchUpTimers.delete(flow.id);
    }

    this.system.remove(flow.id);
    this.files.remove(flow.id);
    this.messages.remove(flow.id);
  }

  unregisterAll(flows: FlowDefinition[]): void {
    for (const flow of flows) {
      this.unregister(flow);
    }
  }
}
