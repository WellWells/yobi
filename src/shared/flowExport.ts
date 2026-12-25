import { FLOW_EXPORT_TYPE } from './types';
import type { FlowDefinition, FlowVariable, TriggerConfig } from './types';
import { botCommandAccessMode, readsOwnerData } from './botCommandAccess';

export const FLOW_EXPORT_VERSION = 1;

export interface FlowExportPayload {
  type: typeof FLOW_EXPORT_TYPE;
  version: typeof FLOW_EXPORT_VERSION;
  flow: FlowDefinition;
}

const VARIABLE_FIELD_IS_USER_DATA: Record<keyof FlowVariable, boolean> = {
  key: false,
  type: false,
  label: false,
  question: false,
  hint: false,
  required: false,
  options: false,
  min: false,
  max: false,
  maxItems: false,
  multiline: false,
  placeholder: false,
  pickTarget: false,
  pickUrlKey: false,
  pickWriteKeys: false,
  hiddenInSetup: false,
  platformKey: false,
  value: true,
};

const TRIGGER_FIELD_IS_USER_DATA: Record<keyof TriggerConfig, boolean> = {
  type: false,
  keys: false,
  cronExpression: false,
  scheduleMode: false,
  intervalValue: false,
  intervalUnit: false,
  weekdays: false,
  scheduleHour: false,
  scheduleMinute: false,
  repeatWithinDay: false,
  repeatEveryValue: false,
  repeatEveryUnit: false,
  endHour: false,
  endMinute: false,
  intervalMinuteOffset: false,
  monthDays: false,
  scheduleMonth: false,
  scheduleDay: false,
  onceDate: false,
  catchUpMissed: false,
  deleteAfterRun: false,
  botCommand: false,
  botCommandDescription: false,
  botInputVariable: false,
  botAccess: false,
  botAllowedUserIds: true,
  chatCommand: false,
  chatCommandDescription: false,
  chatInputVariable: false,
  systemEvent: false,
  watchFolder: true,
  watchPattern: false,
  watchSubfolders: false,
  messagePlatform: false,
  messageChats: true,
  messageAccount: true,
  messageKeyword: false,
};

const USER_DATA_TRIGGER_FIELDS = (Object.keys(TRIGGER_FIELD_IS_USER_DATA) as (keyof TriggerConfig)[])
  .filter((field) => TRIGGER_FIELD_IS_USER_DATA[field]);

function stripTrigger(trigger: TriggerConfig, steps: FlowDefinition['steps']): TriggerConfig {
  const out = { ...trigger };
  if (trigger.type === 'bot' && trigger.botAccess === undefined) {
    const mode = botCommandAccessMode(undefined, trigger.botAllowedUserIds, readsOwnerData(steps));
    if (mode !== 'all') out.botAccess = mode;
  }
  for (const field of USER_DATA_TRIGGER_FIELDS) delete out[field];
  return out;
}

const HIDDEN_TRIGGER_FIELDS = USER_DATA_TRIGGER_FIELDS.filter((field) => field !== 'botAllowedUserIds');

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
}

export function hidesTriggerFields(triggers: readonly TriggerConfig[]): boolean {
  return triggers.some((trigger) => HIDDEN_TRIGGER_FIELDS.some((field) => !isBlank(trigger[field])));
}

function shownSettings(trigger: Record<string, unknown>): string {
  const hidden = new Set<string>([...HIDDEN_TRIGGER_FIELDS, 'botAllowedUserIds', 'botAccess', 'id']);
  return JSON.stringify(Object.keys(trigger).filter((key) => !hidden.has(key) && !isBlank(trigger[key])).sort().map((key) => [key, trigger[key]]));
}

export function shownTriggerId(index: number): string {
  return `t${index + 1}`;
}

export function withHiddenTriggerFields(written: readonly unknown[], saved: readonly TriggerConfig[]): unknown[] {
  const replies = written.map((raw) => (typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : null));
  const left = new Set(saved.keys());
  const from = new Map<number, TriggerConfig>();
  const nobodys = new Set<number>();
  const settle = (fits: (reply: Record<string, unknown>, trigger: TriggerConfig, place: number) => boolean): void => {
    for (const anywhere of [false, true]) {
      replies.forEach((reply, index) => {
        if (!reply || from.has(index) || nobodys.has(index)) return;
        const place = [...left].find((at) => (anywhere || at === index) && fits(reply, saved[at], at));
        if (place === undefined) return;
        left.delete(place);
        from.set(index, saved[place]);
      });
    }
  };
  const sameKind = (reply: Record<string, unknown>, trigger: TriggerConfig): boolean =>
    trigger.type === reply.type && trigger.messagePlatform === reply.messagePlatform;
  settle((reply, _trigger, place) => reply.id === shownTriggerId(place));
  if (saved.length > 1) replies.forEach((reply, index) => { if (!isBlank(reply?.id) && !from.has(index)) nobodys.add(index); });
  settle((reply, trigger) => shownSettings({ ...trigger }) === shownSettings(reply));
  settle(sameKind);
  return replies.map((reply, index) => {
    const own = from.get(index);
    if (!reply || !own || !sameKind(reply, own)) return written[index];
    const kept = HIDDEN_TRIGGER_FIELDS.filter((field) => !isBlank(own[field]) && isBlank(reply[field]));
    return kept.length > 0 ? { ...reply, ...Object.fromEntries(kept.map((field) => [field, own[field]])) } : reply;
  });
}

export function stripTriggerUserIds(flow: FlowDefinition): FlowDefinition {
  const strip = (trigger: TriggerConfig): TriggerConfig => stripTrigger(trigger, flow.steps);
  return {
    ...flow,
    trigger: strip(flow.trigger),
    ...(flow.extraTriggers ? { extraTriggers: flow.extraTriggers.map(strip) } : {}),
  };
}

export function stripVariableValues(flow: FlowDefinition): FlowDefinition {
  if (!flow.variables?.length) return flow;
  return {
    ...flow,
    variables: flow.variables.map((variable) => {
      const declaration = Object.fromEntries(
        Object.entries(variable)
          .filter(([field]) => !VARIABLE_FIELD_IS_USER_DATA[field as keyof FlowVariable]),
      ) as Omit<FlowVariable, 'value'>;
      return { ...declaration, value: '' };
    }),
  };
}

export function buildFlowExportPayload(flow: FlowDefinition): FlowExportPayload {
  return {
    type: FLOW_EXPORT_TYPE,
    version: FLOW_EXPORT_VERSION,
    flow: stripTriggerUserIds(stripVariableValues(flow)),
  };
}
