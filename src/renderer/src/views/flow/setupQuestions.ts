import { isUsableWatchFolder } from '../../../../shared/flowFileTrigger';
import { MAX_MESSAGE_CHATS, isMessageSourcePlatform, messageTriggerChats } from '../../../../shared/flowMessageTrigger';
import { missingRequiredVariables } from '../../../../shared/flowVariables';
import { parseBotPlatform } from '../../../../shared/types';
import type { BotPlatform, FlowDefinition, FlowSetupNeed, FlowVariable, MessageSourcePlatform, SkillInstance, SkillType } from '../../../../shared/types';

type Translate = (key: string) => string;

const WATCH_FOLDER_QUESTION_KEY = 'trigger.watchFolder';
export const MESSAGE_CHATS_QUESTION_KEY = 'trigger.messageChats';
export const CALENDAR_QUESTION_KEY = 'step.calendar';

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

export function withMessageAccount(flow: FlowDefinition, account: string): FlowDefinition {
  const { messageAccount: _replaced, ...trigger } = flow.trigger;
  return { ...flow, trigger: { ...trigger, ...(account ? { messageAccount: account } : {}), messageChats: [] } };
}

const remindsOfEvents = (step: SkillInstance): boolean => step.type === 'calendar' && step.config.range === 'soon';

function calendarQuestion(flow: FlowDefinition, t: Translate): FlowVariable | null {
  const step = flow.steps.find(remindsOfEvents);
  if (!step) return null;
  return {
    key: CALENDAR_QUESTION_KEY,
    type: 'text',
    label: t('flow.skill.calendar.calendar'),
    question: t('flow.templates.beforeEvent.calendar.question'),
    hint: t('flow.templates.beforeEvent.calendar.hint'),
    value: step.config.calendar ?? '',
    required: true,
  };
}

export function withCalendar(flow: FlowDefinition, calendar: string): FlowDefinition {
  return { ...flow, steps: flow.steps.map((step) => (remindsOfEvents(step) ? { ...step, config: { ...step.config, calendar } } : step)) };
}

const readsLine = (step: SkillInstance): boolean => step.type === 'line_read';

export function readsLineChats(flow: FlowDefinition): boolean {
  return flow.steps.some(readsLine);
}

export function lineReadAccount(flow: FlowDefinition): string {
  return flow.steps.find(readsLine)?.config.account ?? '';
}

export function withLineReadAccount(flow: FlowDefinition, account: string): FlowDefinition {
  return {
    ...flow,
    steps: flow.steps.map((step) => (readsLine(step) ? { ...step, config: { ...step.config, account } } : step)),
    ...(flow.variables ? { variables: flow.variables.map((variable) => (variable.type === 'lineChat' ? { ...variable, value: '' } : variable)) } : {}),
  };
}

export function accountOfLineChat(key: string, steps: readonly SkillInstance[]): string {
  return steps.find((step) => readsLine(step) && (step.config.chat ?? '').includes(`{{var.${key}}}`))?.config.account ?? '';
}

function triggerQuestion(flow: FlowDefinition, t: Translate): FlowVariable | null {
  return watchFolderQuestion(flow, t) ?? messageChatsQuestion(flow, t);
}

export function setupQuestions(flow: FlowDefinition, t: Translate): FlowVariable[] {
  const asked = [triggerQuestion(flow, t), calendarQuestion(flow, t)].filter((question) => question !== null);
  return [...asked, ...(flow.variables ?? []).filter((variable) => !variable.hiddenInSetup)];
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
  const calendar = calendarQuestion(flow, t);
  const calendarMissing = calendar && !calendar.value ? [calendar] : [];
  return [...triggerMissing, ...calendarMissing, ...missingRequiredVariables(flow).filter((variable) => variable.type !== 'chat')];
}

export function recipientLeftForLater(flow: FlowDefinition): boolean {
  return missingRequiredVariables(flow).some((variable) => variable.type === 'chat');
}

function sendingPlatform(flow: FlowDefinition): BotPlatform | null {
  const step = flow.steps.find(({ type }) => type === 'bot');
  if (!step) return null;
  const written = (step.config.platform ?? '').replace(/^\{\{var\.(\w+)\}\}$/, (_all, key: string) => (
    flow.variables?.find((variable) => variable.key === key)?.value ?? ''
  ));
  return parseBotPlatform(written) ?? 'telegram';
}

export function pushBotMissing(flow: FlowDefinition, ready: ReadonlySet<BotPlatform>): BotPlatform | null {
  if (!flow.variables?.some((variable) => variable.type === 'chat' && variable.required)) return null;
  const platform = sendingPlatform(flow);
  return platform && platform !== 'lineSelf' && !ready.has(platform) ? platform : null;
}
