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
