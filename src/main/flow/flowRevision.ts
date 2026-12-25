import type { FlowDefinition, SkillInstance, SkillType, TriggerConfig } from '../../shared/types';
import { DEFAULT_SKILL_CONFIG } from '../../shared/flowSkillSchema';
import { botStepTargets } from '../../shared/botRecipients';
import { createEntityId } from './flowPersistence';
import { botTriggerAccess, isBotCommandAdminOnly, isBotCommandRestricted } from '../../shared/botCommandAccess';

export { SENSITIVE_STEP_TYPES } from '../../shared/flowAtComputer';

function comparableConfig(step: SkillInstance): string {
  const config: Record<string, string> = { ...(DEFAULT_SKILL_CONFIG[step.type] ?? {}), ...step.config };
  if (step.type === 'bot') {
    config.chatIds = botStepTargets(config);
    delete config.chatId;
  }
  return JSON.stringify(config, Object.keys(config).sort());
}

function unseenKeys(step: SkillInstance): Record<string, string> {
  const defaults = DEFAULT_SKILL_CONFIG[step.type] ?? {};
  return Object.fromEntries(Object.entries(step.config).filter(([key]) => !(key in defaults) && !(step.type === 'bot' && key === 'chatId')));
}

function botCommandOf(trigger: TriggerConfig): string {
  return (trigger.botCommand ?? '').trim().replace(/^\//, '').toLowerCase();
}

const MEANING_FIELDS = [
  'type', 'keys', 'cronExpression', 'botCommand', 'botCommandDescription', 'botInputVariable',
  'chatCommand', 'chatCommandDescription', 'chatInputVariable', 'systemEvent',
  'watchFolder', 'watchPattern', 'watchSubfolders', 'messagePlatform', 'messageAccount', 'messageChats', 'messageKeyword',
] as const;

function triggerMeaning(trigger: TriggerConfig): string {
  const plain = (value: unknown): string => String(value ?? '').trim();
  return JSON.stringify(MEANING_FIELDS.map((field) => {
    const value: unknown = trigger[field];
    return Array.isArray(value) ? value.map(plain) : plain(value);
  }));
}

type BotAccessFields = Pick<TriggerConfig, 'botAccess' | 'botAllowedUserIds'>;

function accessOf(trigger: TriggerConfig): BotAccessFields {
  return {
    ...(trigger.botAccess !== undefined ? { botAccess: trigger.botAccess } : {}),
    ...(trigger.botAllowedUserIds !== undefined ? { botAllowedUserIds: [...trigger.botAllowedUserIds] } : {}),
  };
}

function hasAccess(trigger: TriggerConfig): boolean {
  return trigger.botAccess !== undefined || Boolean(trigger.botAllowedUserIds?.length);
}

function newCommandAccess(
  previousBots: readonly TriggerConfig[],
  vanished: readonly TriggerConfig[],
  newCount: number,
): BotAccessFields | undefined {
  if (vanished.length === 1 && newCount === 1) return accessOf(vanished[0]!);
  if (previousBots.length === 0 || previousBots.some((trigger) => !isBotCommandRestricted(botTriggerAccess(trigger)))) return undefined;
  if (previousBots.every((trigger) => isBotCommandAdminOnly(botTriggerAccess(trigger)))) return { botAccess: 'admins' };
  return { botAccess: 'users', botAllowedUserIds: [...new Set(previousBots.flatMap((trigger) => trigger.botAllowedUserIds ?? []))] };
}

function sameCommandAccess(sameCommand: readonly TriggerConfig[]): BotAccessFields | undefined {
  const pick = sameCommand.find((trigger) => isBotCommandRestricted(botTriggerAccess(trigger))) ?? sameCommand.find(hasAccess);
  return pick ? accessOf(pick) : undefined;
}

function keptTriggers(revised: readonly TriggerConfig[], previous: readonly TriggerConfig[]): TriggerConfig[] {
  const previousBots = previous.filter((trigger) => trigger.type === 'bot');
  const revisedCommands = new Set(revised.filter((trigger) => trigger.type === 'bot').map(botCommandOf));
  const previousCommands = new Set(previousBots.map(botCommandOf));
  const vanished = previousBots.filter((trigger) => !revisedCommands.has(botCommandOf(trigger)));
  const newCount = revised.filter((trigger) => trigger.type === 'bot' && !previousCommands.has(botCommandOf(trigger))).length;
  const newAccess = newCommandAccess(previousBots, vanished, newCount);
  return revised.map((next) => {
    const same = previous.find((trigger) => triggerMeaning(trigger) === triggerMeaning(next));
    if (same) return same;
    if (next.type !== 'bot') return next;
    if (hasAccess(next)) return next;
    const sameCommand = previousBots.filter((trigger) => botCommandOf(trigger) === botCommandOf(next));
    const access = sameCommand.length ? sameCommandAccess(sameCommand) : newAccess;
    return access && (access.botAccess !== undefined || access.botAllowedUserIds?.length) ? { ...next, ...access } : next;
  });
}

function withoutAccess(trigger: TriggerConfig): TriggerConfig {
  const { botAccess: _mode, botAllowedUserIds: _ids, ...rest } = trigger;
  return rest;
}

export function restoredTriggers(version: readonly TriggerConfig[], current: readonly TriggerConfig[]): TriggerConfig[] {
  const currentBots = current.filter((trigger) => trigger.type === 'bot');
  const currentCommands = new Set(currentBots.map(botCommandOf));
  const versionCommands = new Set(version.filter((trigger) => trigger.type === 'bot').map(botCommandOf));
  const vanished = currentBots.filter((trigger) => !versionCommands.has(botCommandOf(trigger)));
  const newCount = version.filter((trigger) => trigger.type === 'bot' && !currentCommands.has(botCommandOf(trigger))).length;
  const decided = newCommandAccess(currentBots, vanished, newCount) !== undefined;
  const stripped = version.map((trigger) => (
    trigger.type === 'bot' && (currentCommands.has(botCommandOf(trigger)) || decided) ? withoutAccess(trigger) : trigger
  ));
  return keptTriggers(stripped, current);
}

export function mergeRevision(
  original: FlowDefinition,
  revised: FlowDefinition,
  stepIds: ReadonlyArray<string | undefined>,
  newId: () => string = createEntityId,
): FlowDefinition {
  const byId = new Map(original.steps.map((step) => [step.id, step]));
  const claimed = new Set<string>();
  const steps = revised.steps.map((step, index) => {
    const id = stepIds[index];
    const before = id ? byId.get(id) : undefined;
    const label = (step.label ?? '').trim() === step.type ? (before?.label === step.label ? step.label : '') : step.label;
    const { color: _modelColor, ...definition } = step;
    if (!before || before.type !== step.type || claimed.has(before.id)) return { ...definition, label, id: newId() };
    claimed.add(before.id);
    return { ...definition, id: before.id, label, ...(before.color ? { color: before.color } : {}), config: { ...unseenKeys(before), ...step.config } };
  });
  const [trigger, ...extraTriggers] = keptTriggers(
    [revised.trigger, ...(revised.extraTriggers ?? [])],
    [original.trigger, ...(original.extraTriggers ?? [])],
  );
  const { extraTriggers: _previousExtras, ...rest } = original;
  return {
    ...rest,
    name: revised.name || original.name,
    description: revised.description,
    trigger: trigger!,
    ...(extraTriggers.length ? { extraTriggers } : {}),
    steps,
  };
}

export interface StepRef {
  label: string;
  type: SkillType;
}

export interface FlowDiff {
  added: StepRef[];
  removed: StepRef[];
  changed: StepRef[];
  renamedFrom?: string;
  trigger: boolean;
}

export function sameStep(a: SkillInstance, b: SkillInstance): boolean {
  return a.type === b.type && a.label === b.label && a.outputKey === b.outputKey && comparableConfig(a) === comparableConfig(b);
}

function triggerKey(flow: FlowDefinition): string {
  return [flow.trigger, ...(flow.extraTriggers ?? [])].map(triggerMeaning).join('|');
}

export function diffFlows(before: FlowDefinition, after: FlowDefinition): FlowDiff {
  const ref = (step: SkillInstance): StepRef => ({ label: step.label, type: step.type });
  const afterIds = new Set(after.steps.map((step) => step.id));
  const beforeById = new Map(before.steps.map((step) => [step.id, step]));
  return {
    added: after.steps.filter((step) => !beforeById.has(step.id)).map(ref),
    removed: before.steps.filter((step) => !afterIds.has(step.id)).map(ref),
    changed: after.steps.filter((step) => {
      const previous = beforeById.get(step.id);
      return previous !== undefined && !sameStep(previous, step);
    }).map(ref),
    ...(before.name !== after.name ? { renamedFrom: before.name } : {}),
    trigger: triggerKey(before) !== triggerKey(after),
  };
}

export function isEmptyDiff(diff: FlowDiff): boolean {
  return diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0 && !diff.renamedFrom && !diff.trigger;
}
