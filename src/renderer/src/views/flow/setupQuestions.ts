import { isUsableWatchFolder } from '../../../../shared/flowFileTrigger';
import { MAX_MESSAGE_CHATS, isMessageSourcePlatform, messageTriggerChats } from '../../../../shared/flowMessageTrigger';
import { missingRequiredVariables } from '../../../../shared/flowVariables';
import type { FlowDefinition, FlowSetupNeed, FlowVariable, MessageSourcePlatform, SkillType } from '../../../../shared/types';

type Translate = (key: string) => string;

/**
 * The keys the wizard's trigger questions go by. They are not flow variables and are never saved
 * as such; the dot keeps them apart from every variable key, which cannot hold one.
 */
const WATCH_FOLDER_QUESTION_KEY = 'trigger.watchFolder';
export const MESSAGE_CHATS_QUESTION_KEY = 'trigger.messageChats';

/**
 * The connections the wizard warns about before "Add". The rest have their own place in it: the
 * bot its banner and the recipient field's hint, the downloader its install row. A calendar is
 * left out because the one template that reads it, the morning brief, runs without one.
 */
export const WIZARD_SETUP_NEEDS: readonly FlowSetupNeed[] = ['line', 'mailbox', 'email', 'telegram'];

/** Where the wizard's "Open settings" goes: Telegram is set up under Bots, the rest under Connectors. */
export function setupNeedsCategory(needs: readonly FlowSetupNeed[]): 'bots' | 'connectors' {
  return needs.length > 0 && needs.every((need) => need === 'telegram') ? 'bots' : 'connectors';
}

/**
 * The step a message trigger's source reads through, for the setup check: hearing a LINE chat
 * needs what reading one does (the LINE reader on), hearing a Telegram group what reading one does
 * (the Telegram bot on), so the wizard asks main the same question for both.
 */
const MESSAGE_SOURCE_SKILL: Readonly<Record<MessageSourcePlatform, SkillType>> = {
  lineSelf: 'line_read',
  telegram: 'telegram_read',
};

/** The skill types whose setup the wizard checks: the steps', and the message trigger's source. */
export function setupCheckSkills(flow: FlowDefinition): SkillType[] {
  const skills = new Set<SkillType>(flow.steps.map((s) => s.type));
  const platform = flow.trigger.messagePlatform;
  if (flow.trigger.type === 'message' && isMessageSourcePlatform(platform)) skills.add(MESSAGE_SOURCE_SKILL[platform]);
  return [...skills].sort();
}

/**
 * A file trigger's folder is the one setting a template cannot seed (a schedule or a command name
 * has a safe default; which folder to watch is only the user's to know), so the wizard asks for it
 * as it asks for a variable. The answer goes into the trigger, which stays its only home: no
 * variable mirrors it, so the folder changed later in the trigger is the folder watched.
 */
export function watchFolderQuestion(flow: FlowDefinition, t: Translate): FlowVariable | null {
  if (flow.trigger.type !== 'file') return null;
  return {
    key: WATCH_FOLDER_QUESTION_KEY,
    type: 'folder',
    label: t('flow.trigger.file.folder'),
    question: t('flow.setup.watchFolder.question'),
    hint: t('flow.trigger.file.hint'),
    value: flow.trigger.watchFolder ?? '',
    required: true,
  };
}

export function withWatchFolder(flow: FlowDefinition, folder: string): FlowDefinition {
  return { ...flow, trigger: { ...flow.trigger, watchFolder: folder } };
}

/**
 * A message trigger's chats, asked for the same way and for the same reason: which chats to hear
 * is only the user's to know, and the trigger is their only home. The value is the chats joined
 * by commas; the wizard draws the trigger's own chat picker for it (`MessageChatsField`).
 */
export function messageChatsQuestion(flow: FlowDefinition, t: Translate): FlowVariable | null {
  if (flow.trigger.type !== 'message') return null;
  return {
    key: MESSAGE_CHATS_QUESTION_KEY,
    type: 'text',
    label: t('flow.trigger.message.chats'),
    question: t('flow.setup.messageChats.question'),
    value: messageTriggerChats(flow.trigger).join(','),
    required: true,
  };
}

export function withMessageChats(flow: FlowDefinition, chats: readonly string[]): FlowDefinition {
  return { ...flow, trigger: { ...flow.trigger, messageChats: [...chats] } };
}

/** The question the trigger itself needs answered, if any: a folder to watch or chats to hear. */
function triggerQuestion(flow: FlowDefinition, t: Translate): FlowVariable | null {
  return watchFolderQuestion(flow, t) ?? messageChatsQuestion(flow, t);
}

/** Every question the wizard asks, in order: the trigger's first, then the variables it shows. */
export function setupQuestions(flow: FlowDefinition, t: Translate): FlowVariable[] {
  const trigger = triggerQuestion(flow, t);
  const variables = (flow.variables ?? []).filter((variable) => !variable.hiddenInSetup);
  return trigger ? [trigger, ...variables] : variables;
}

/** Whether the trigger's own question still keeps "Add" off. */
function triggerAnswerMissing(flow: FlowDefinition, question: FlowVariable): boolean {
  if (question.key === MESSAGE_CHATS_QUESTION_KEY) {
    const count = messageTriggerChats(flow.trigger).length;
    return count === 0 || count > MAX_MESSAGE_CHATS;
  }
  return !isUsableWatchFolder(question.value);
}

/** What still keeps "Add" off: no usable folder or no chats, then blank required variables. */
export function setupMissing(flow: FlowDefinition, t: Translate): FlowVariable[] {
  const trigger = triggerQuestion(flow, t);
  const triggerMissing = trigger && triggerAnswerMissing(flow, trigger) ? [trigger] : [];
  return [...triggerMissing, ...missingRequiredVariables(flow)];
}
