import { isUsableWatchFolder } from '../../../../shared/flowFileTrigger';
import { MAX_MESSAGE_CHATS, isMessageSourcePlatform, messageTriggerChats } from '../../../../shared/flowMessageTrigger';
import { missingRequiredVariables } from '../../../../shared/flowVariables';
import type { FlowDefinition, FlowSetupNeed, FlowVariable, MessageSourcePlatform, SkillType } from '../../../../shared/types';

type Translate = (key: string) => string;

const WATCH_FOLDER_QUESTION_KEY = 'trigger.watchFolder';
export const MESSAGE_CHATS_QUESTION_KEY = 'trigger.messageChats';

export const WIZARD_SETUP_NEEDS: readonly FlowSetupNeed[] = ['line', 'mailbox', 'email', 'telegram'];

export function setupNeedsCategory(needs: readonly FlowSetupNeed[]): 'bots' | 'connectors' {
  return needs.length > 0 && needs.every((need) => need === 'telegram') ? 'bots' : 'connectors';
}

const MESSAGE_SOURCE_SKILL: Readonly<Record<MessageSourcePlatform, SkillType>> = {
  lineSelf: 'line_read',
  telegram: 'telegram_read',
};

export function setupCheckSkills(flow: FlowDefinition): SkillType[] {
  const skills = new Set<SkillType>(flow.steps.map((s) => s.type));
  const platform = flow.trigger.messagePlatform;
  if (flow.trigger.type === 'message' && isMessageSourcePlatform(platform)) skills.add(MESSAGE_SOURCE_SKILL[platform]);
  return [...skills].sort();
}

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

function triggerQuestion(flow: FlowDefinition, t: Translate): FlowVariable | null {
  return watchFolderQuestion(flow, t) ?? messageChatsQuestion(flow, t);
}

export function setupQuestions(flow: FlowDefinition, t: Translate): FlowVariable[] {
  const trigger = triggerQuestion(flow, t);
  const variables = (flow.variables ?? []).filter((variable) => !variable.hiddenInSetup);
  return trigger ? [trigger, ...variables] : variables;
}

function triggerAnswerMissing(flow: FlowDefinition, question: FlowVariable): boolean {
  if (question.key === MESSAGE_CHATS_QUESTION_KEY) {
    const count = messageTriggerChats(flow.trigger).length;
    return count === 0 || count > MAX_MESSAGE_CHATS;
  }
  return !isUsableWatchFolder(question.value);
}

export function setupMissing(flow: FlowDefinition, t: Translate): FlowVariable[] {
  const trigger = triggerQuestion(flow, t);
  const triggerMissing = trigger && triggerAnswerMissing(flow, trigger) ? [trigger] : [];
  return [...triggerMissing, ...missingRequiredVariables(flow)];
}
