import { BUILTIN_LYRICS_SERVER_ID } from './builtinConnectors';
import type { BotPlatform, FlowDefinition, SkillInstance, SkillType } from './types';
import { parseBotPlatform } from './types';
import { botStepTargets, splitTargets } from './botRecipients';
import { HOTKEY_SELECTION_VAR } from './flowReferenceCheck';
import { extractTemplateVariables, outsideShellVariables } from './templateVariables';

export function normalizeAllowedUserIds(raw: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw ?? []) {
    const id = String(entry).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export type BotCommandAccessMode = 'all' | 'users' | 'admins';

export function isBotCommandAccessMode(value: unknown): value is BotCommandAccessMode {
  return value === 'all' || value === 'users' || value === 'admins';
}

const OWNER_DATA_STEP_TYPES: ReadonlySet<SkillType> = new Set<SkillType>([
  'line_read', 'telegram_read', 'calendar', 'mail_fetch', 'file_read', 'file_list', 'clipboard', 'capture', 'sysinfo', 'mcp',
]);

const OWNER_DATA_VARIABLES: ReadonlySet<string> = new Set(['clipboard', HOTKEY_SELECTION_VAR]);

type StepShape = Pick<SkillInstance, 'type' | 'config'>;

function referencesOwnerData(config: StepShape['config'] | undefined): boolean {
  return Object.values(config ?? {}).some((value) => typeof value === 'string'
    && extractTemplateVariables(value).some((name) => OWNER_DATA_VARIABLES.has(name.split('.')[0]!.trim())));
}

function stepReadsOwnerData(step: StepShape): boolean {
  if (step.type === 'mcp' && step.config?.server === BUILTIN_LYRICS_SERVER_ID && step.config.tool === 'lyrics_find') {
    return referencesOwnerData(step.config);
  }
  if (OWNER_DATA_STEP_TYPES.has(step.type) && !(step.type === 'clipboard' && (step.config?.action ?? '').trim() === 'write')) return true;
  if (step.type === 'llm' && !['', 'false'].includes((step.config?.useUserMemory ?? '').trim())) return true;
  if (step.type === 'llm' && !['', 'false'].includes((step.config?.useTools ?? '').trim())) return true;
  if (step.type === 'shell' && outsideShellVariables(step.config?.command).length > 0) return true;
  return referencesOwnerData(step.config);
}

export function readsOwnerData(steps: readonly StepShape[] | undefined): boolean {
  return (steps ?? []).some(stepReadsOwnerData);
}

export function flowReadsOwnerData(flow: Pick<FlowDefinition, 'trigger' | 'extraTriggers' | 'steps'>): boolean {
  return readsOwnerData(flow.steps)
    || [flow.trigger, ...(flow.extraTriggers ?? [])].some((trigger) => trigger?.type === 'file' || trigger?.type === 'message');
}

export const OWNER_ACTION_STEP_TYPES: ReadonlySet<SkillType> = new Set<SkillType>([
  'file_write', 'file_download', 'youtube_download', 'x_media', 'email_send', 'http', 'clipboard',
  'browser_open', 'sticker_store',
  'line_send',
]);

export interface FlowAsker {
  platform: BotPlatform;
  userId: string;
}

const TRIGGER_CHAT_TOKEN = '{{bot.triggerChatId}}';

function postsAsOwner(step: StepShape, asker: FlowAsker | undefined): boolean {
  if (step.type !== 'bot') return false;
  const config = step.config ?? {};
  const raw = (config.platform ?? '').trim();
  const platform = /\{\{[^}]+\}\}/.test(raw) ? 'auto' : parseBotPlatform(raw) ?? 'auto';
  if (platform !== 'lineSelf' && platform !== 'auto') return false;
  const targets = splitTargets(botStepTargets(config));
  if (targets.length === 0) return true;
  return targets.some((target) => {
    if (target.replace(/\s+/g, '') === TRIGGER_CHAT_TOKEN) return false;
    return !(asker && target === asker.userId && (platform === 'auto' || asker.platform === 'lineSelf'));
  });
}

export function actsAsOwner(steps: readonly StepShape[] | undefined, asker?: FlowAsker): boolean {
  return (steps ?? []).some((step) => (
    (OWNER_ACTION_STEP_TYPES.has(step.type)
      && !(step.type === 'clipboard' && (step.config?.action ?? '').trim() !== 'write'))
    || postsAsOwner(step, asker)
  ));
}

export interface BotCommandAccess {
  access?: BotCommandAccessMode;
  allowedUserIds?: readonly string[];
  ownerData?: boolean;
}

export function botCommandAccessMode(
  access: unknown,
  allowedUserIds: readonly string[] | undefined,
  ownerData = false,
): BotCommandAccessMode {
  if (isBotCommandAccessMode(access)) return access;
  if (normalizeAllowedUserIds(allowedUserIds).length > 0) return 'users';
  return ownerData ? 'admins' : 'all';
}

function modeOf(command: BotCommandAccess): BotCommandAccessMode {
  return botCommandAccessMode(command.access, command.allowedUserIds, command.ownerData === true);
}

export function isBotCommandRestricted(command: BotCommandAccess): boolean {
  return modeOf(command) !== 'all';
}

export function isBotCommandAdminOnly(command: BotCommandAccess): boolean {
  return modeOf(command) === 'admins';
}

export interface BotCommandCaller {
  admin: boolean;
}

export function isBotCommandAllowed(command: BotCommandAccess, userId: string, caller?: BotCommandCaller): boolean {
  const mode = modeOf(command);
  if (mode === 'all') return true;
  if (mode === 'admins') return caller?.admin === true;
  return normalizeAllowedUserIds(command.allowedUserIds).includes(String(userId).trim());
}

export function isBotCommandClosed(command: BotCommandAccess): boolean {
  return modeOf(command) === 'users' && normalizeAllowedUserIds(command.allowedUserIds).length === 0;
}

export function botTriggerAccess(
  trigger: { botAccess?: BotCommandAccessMode; botAllowedUserIds?: readonly string[] },
  steps?: readonly StepShape[],
): BotCommandAccess {
  const access: BotCommandAccess = { access: trigger.botAccess, allowedUserIds: trigger.botAllowedUserIds };
  return readsOwnerData(steps) ? { ...access, ownerData: true } : access;
}

export function isFlowRunAllowed(
  commands: readonly (BotCommandAccess & { flowId: string; inputVariable: string })[],
  run: { flowId: string; inputVariable: string },
  userId: string,
  caller?: BotCommandCaller,
): boolean {
  return commands.some((command) => command.flowId === run.flowId && command.inputVariable === run.inputVariable
    && isBotCommandAllowed(command, userId, caller));
}
