import type { FlowVariable, SkillInstance, TriggerConfig } from './types';
import { FLOW_VAR_PREFIX } from './flowVariables';
import { isShareLinkFormat } from './shareFormat';
import { FILE_TRIGGER_NAME_VAR, hasFileTrigger } from './flowFileTrigger';
import { parseLlmExportFormats } from './fileOutputStep';
import { MESSAGE_TRIGGER_VAR, MESSAGE_TRIGGER_VARS, hasMessageTrigger } from './flowMessageTrigger';

const FILE_PRODUCER_TYPES = new Set<string>(['capture', 'file_write', 'file_download', 'youtube_download', 'x_media', 'sticker_store']);
const BOT_TRIGGER_VARS = new Set<string>(['bot.triggerChatId', 'bot.triggerUserId', 'bot.triggerPlatform']);
export const HOTKEY_SELECTION_VAR = 'selection';
const VAR_REF_RE = /\{\{([^{}]+)\}\}/g;

function isFileProducer(step: SkillInstance): boolean {
  if (FILE_PRODUCER_TYPES.has(step.type)) return true;
  if (step.type === 'share') return !isShareLinkFormat(step.config.format);
  return step.type === 'llm' && parseLlmExportFormats(step.config.exportFormat).length > 0;
}

export function triggerInputVariables(triggers: TriggerConfig[]): string[] {
  const vars: string[] = [];
  for (const trigger of triggers) {
    if (trigger.type === 'bot') vars.push(trigger.botInputVariable?.trim() || 'input');
    else if (trigger.type === 'chat') vars.push(trigger.chatInputVariable?.trim() || 'input');
  }
  return vars;
}

interface LoopFrame {
  loopVar: string;
  addedKeys: string[];
  fileBefore: boolean;
}

export type ReferenceIssueReason =
  | 'unknown'
  | 'unknownField'
  | 'later'
  | 'outOfScope'
  | 'loopVarOutside'
  | 'hotkeyOnly'
  | 'fileMissing'
  | 'fileTriggerOnly'
  | 'messageTriggerOnly'
  | 'botTriggerMissing'
  | 'botUnknownField';

export interface ReferenceIssue {
  stepIndex: number;
  field: string;
  ref: string;
  reason: ReferenceIssueReason;
  source?: number;
}

export function findReferenceIssues(
  steps: SkillInstance[],
  triggers: TriggerConfig[],
  variables: FlowVariable[] = [],
): ReferenceIssue[] {
  const hasBotTrigger = triggers.some((t) => t.type === 'bot');
  const hasHotkeyTrigger = triggers.some((t) => t.type === 'hotkey');
  const exactVars = new Set<string>(['clipboard', 'timestamp', 'flow.name', ...triggerInputVariables(triggers)]);
  if (hasBotTrigger) BOT_TRIGGER_VARS.forEach((v) => exactVars.add(v));
  if (hasHotkeyTrigger) exactVars.add(HOTKEY_SELECTION_VAR);
  for (const variable of variables) exactVars.add(`${FLOW_VAR_PREFIX}.${variable.key}`);
  const exactRoots = new Set<string>(['clipboard', 'timestamp', 'flow', FLOW_VAR_PREFIX]);
  if (hasHotkeyTrigger) exactRoots.add(HOTKEY_SELECTION_VAR);
  const messageTrigger = hasMessageTrigger(triggers);
  if (messageTrigger) {
    MESSAGE_TRIGGER_VARS.forEach((v) => exactVars.add(v));
    exactRoots.add(MESSAGE_TRIGGER_VAR);
  }

  const keyDefinedAt = new Map<string, number>();
  const loopVarAt = new Map<string, number>();
  steps.forEach((step, i) => {
    if (step.outputKey && !keyDefinedAt.has(step.outputKey)) keyDefinedAt.set(step.outputKey, i);
    const loopVar = step.type === 'loop' ? step.config.loopVar?.trim() || 'item' : '';
    if (loopVar && !loopVarAt.has(loopVar)) loopVarAt.set(loopVar, i);
  });

  const availableKeys = new Set<string>();
  const frames: LoopFrame[] = [];
  const fileTrigger = hasFileTrigger(triggers);
  let fileAvailable = fileTrigger;
  const issues: ReferenceIssue[] = [];
  const seen = new Set<string>();

  function judge(name: string, i: number): Pick<ReferenceIssue, 'reason' | 'source'> | null {
    const root = name.split('.')[0].trim();
    if (exactVars.has(name)) return null;
    if (availableKeys.has(root) || frames.some((f) => f.loopVar === root)) return null;
    if (root === 'file') {
      if (name === FILE_TRIGGER_NAME_VAR && !fileTrigger) return { reason: 'fileTriggerOnly' };
      return fileAvailable ? null : { reason: 'fileMissing' };
    }
    if (root === 'bot') return { reason: hasBotTrigger ? 'botUnknownField' : 'botTriggerMissing' };
    if (exactRoots.has(root)) return { reason: 'unknownField' };
    const definedAt = keyDefinedAt.get(root);
    if (definedAt !== undefined) return { reason: definedAt >= i ? 'later' : 'outOfScope', source: definedAt };
    if (root === HOTKEY_SELECTION_VAR) return { reason: 'hotkeyOnly' };
    if (root === MESSAGE_TRIGGER_VAR) return { reason: 'messageTriggerOnly' };
    const loopAt = loopVarAt.get(root);
    if (loopAt !== undefined) return { reason: 'loopVarOutside', source: loopAt };
    return { reason: 'unknown' };
  }

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];

    if (step.type !== 'comment') {
      for (const [field, value] of Object.entries(step.config)) {
        for (const match of value.matchAll(VAR_REF_RE)) {
          const name = match[1].trim();
          if (!name) continue;
          const verdict = judge(name, i);
          if (!verdict) continue;
          const id = `${i}\u0000${field}\u0000${name}`;
          if (seen.has(id)) continue;
          seen.add(id);
          issues.push({ stepIndex: i, field, ref: name, ...verdict });
        }
      }
    }

    if (step.outputKey) {
      availableKeys.add(step.outputKey);
      frames[frames.length - 1]?.addedKeys.push(step.outputKey);
    }
    if (step.type === 'loop') {
      frames.push({ loopVar: step.config.loopVar?.trim() || 'item', addedKeys: [], fileBefore: fileAvailable });
    } else if (step.type === 'end_loop') {
      const frame = frames.pop();
      if (frame) {
        for (const key of frame.addedKeys) availableKeys.delete(key);
        fileAvailable = frame.fileBefore;
      }
    }
    if (isFileProducer(step)) fileAvailable = true;
  }

  return issues;
}

export function describeReferenceIssueForModel(issue: ReferenceIssue, stepType: string): string {
  const at = `Step ${issue.stepIndex + 1} ("${stepType}")`;
  const name = issue.ref;
  const root = name.split('.')[0].trim();
  switch (issue.reason) {
    case 'fileTriggerOnly':
      return `${at} references {{${name}}}, which only a file trigger sets — use {{file}} for the path of a file a step produced`;
    case 'fileMissing':
      return `${at} references {{file}}, but neither a file trigger nor a file-producing step (capture, file_write, file_download, youtube_download, x_media, share with a file format, or llm with exportFormat) comes before it in the same scope — a file produced inside a loop is not available after end_loop`;
    case 'messageTriggerOnly':
      return `${at} references {{${name}}}, but the flow has no message trigger`;
    case 'botTriggerMissing':
      return `${at} references {{${name}}}, but the flow has no bot trigger`;
    case 'botUnknownField':
      return `${at} references unknown variable {{${name}}} — bot triggers expose only {{bot.triggerChatId}} and {{bot.triggerUserId}}`;
    case 'unknownField':
      return `${at} references unknown variable {{${name}}} — {{${root}}} has no "${name.slice(root.length + 1)}" sub-variable`;
    case 'later':
      return `${at} references {{${root}}} before it is produced (it is the outputKey of step ${(issue.source ?? 0) + 1}) — reorder the steps or fix the reference`;
    case 'outOfScope':
      return `${at} references {{${root}}}, which is produced inside a loop and no longer exists after its end_loop — move this step inside the loop or aggregate the value first`;
    case 'unknown':
    case 'hotkeyOnly':
    case 'loopVarOutside':
      return `${at} references unknown variable {{${name}}} — every {{...}} must be an EARLIER step's outputKey, an active loop variable, or a documented built-in`;
  }
}

export function checkVariableReferences(
  steps: SkillInstance[],
  triggers: TriggerConfig[],
  variables: FlowVariable[] = [],
): string | null {
  const first = findReferenceIssues(steps, triggers, variables)[0];
  return first ? describeReferenceIssueForModel(first, steps[first.stepIndex].type) : null;
}
