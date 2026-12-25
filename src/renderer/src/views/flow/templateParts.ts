import { buildFlowCronExpression } from '../../../../shared/flowSchedule';
import { COMMON_CURRENCIES } from '../../../../shared/currencies';
import { PROVIDER_URLS } from '../../../../shared/types';
import type { FlowVariable, FlowVariableOption, SkillInstance, SkillType, TriggerConfig } from '../../../../shared/types';
import { DEFAULT_SKILL_CONFIG } from '../../../../shared/flowSkillSchema';
import type { IfOperator } from '../../../../shared/ifCondition';

export function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export type Translate = (key: string) => string;

export function step(type: SkillType, config: Record<string, string>, label: string, outputKey = ''): SkillInstance {
  return { id: makeId(), type, label, config, outputKey };
}

export function llmConfig(prompt: string, extra: Record<string, string> = {}): Record<string, string> {
  return { ...DEFAULT_SKILL_CONFIG.llm, prompt, provider: PROVIDER_URLS.gemini, ...extra };
}

export function weekdayCron(hour: number, minute = 0): TriggerConfig {
  const trigger: TriggerConfig = {
    type: 'cron',
    scheduleMode: 'weekly',
    weekdays: [1, 2, 3, 4, 5],
    scheduleHour: hour,
    scheduleMinute: minute,
    repeatWithinDay: false,
    repeatEveryUnit: 'hours',
    repeatEveryValue: 1,
    endHour: 23,
    endMinute: 59,
  };
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

export function intervalCron(value: number, unit: 'minutes' | 'hours' = 'minutes'): TriggerConfig {
  const trigger: TriggerConfig = {
    type: 'cron',
    scheduleMode: 'interval',
    intervalUnit: unit,
    intervalValue: value,
  };
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

export function hourlyWeekdayCron(startHour: number, endHour: number): TriggerConfig {
  const trigger: TriggerConfig = {
    type: 'cron',
    scheduleMode: 'weekly',
    weekdays: [1, 2, 3, 4, 5],
    scheduleHour: startHour,
    scheduleMinute: 0,
    repeatWithinDay: true,
    repeatEveryUnit: 'hours',
    repeatEveryValue: 1,
    endHour,
    endMinute: 0,
  };
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

export function monthlyCron(days: number[], hour: number, minute = 0): TriggerConfig {
  const trigger: TriggerConfig = {
    type: 'cron',
    scheduleMode: 'monthly',
    monthDays: days,
    scheduleHour: hour,
    scheduleMinute: minute,
    catchUpMissed: true,
  };
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

export function singleWeekdayCron(weekday: number, hour: number, minute = 0): TriggerConfig {
  const trigger: TriggerConfig = {
    type: 'cron',
    scheduleMode: 'weekly',
    weekdays: [weekday],
    scheduleHour: hour,
    scheduleMinute: minute,
    repeatWithinDay: false,
    repeatEveryUnit: 'hours',
    repeatEveryValue: 1,
    endHour: 23,
    endMinute: 59,
  };
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

export function commandTriggers(
  command: string,
  descKey: string,
  t: Translate,
  botAccess?: TriggerConfig['botAccess'],
): { trigger: TriggerConfig; extraTriggers: TriggerConfig[] } {
  return {
    trigger: {
      type: 'bot',
      botCommand: command,
      botCommandDescription: t(descKey),
      botInputVariable: 'input',
      ...(botAccess ? { botAccess } : {}),
    },
    extraTriggers: [{ type: 'chat', chatCommand: command, chatCommandDescription: t(descKey), chatInputVariable: 'input' }],
  };
}

export function replyStep(t: Translate, message = '{{llm_1}}'): SkillInstance {
  return step('bot', {
    chatId: '{{bot.triggerChatId}}',
    message,
    attachment: '',
    attachmentType: 'auto',
    emitFailFlag: 'true',
  }, t('flow.templates.step.reply'), 'bot_1');
}

export function chatVar(t: Translate): FlowVariable {
  return {
    key: 'chatId',
    type: 'chat',
    label: t('flow.templates.var.chatId.label'),
    question: t('flow.templates.var.chatId.question'),
    hint: t('flow.templates.var.chatId.hint'),
    value: '',
    required: true,
  };
}

export function desktopChatVar(t: Translate, hintKey = 'flow.templates.var.chatId.desktopHint'): FlowVariable {
  return { ...chatVar(t), hint: t(hintKey), required: false };
}

export function deliverSteps(t: Translate, title: string, body: string, { perItem = false, outputKey = 'bot_1' } = {}): SkillInstance[] {
  return [
    step('if', { left: '{{var.chatId}}', operator: 'is_empty', right: '' }, t('flow.templates.step.ifDesktop')),
    step('notify', { title, body }, t('flow.templates.step.notify')),
    step('stop', { value: '{{var.chatId}}' }, t('flow.templates.step.stopDesktop')),
    step('end_if', {}, t('flow.skill.end_if')),
    step('bot', {
      chatId: '{{var.chatId}}', message: `${title}\n${body}`, attachment: '', attachmentType: 'auto', emitFailFlag: String(perItem),
    }, t('flow.templates.step.bot'), outputKey),
  ];
}

export function openAnswer(t: Translate, outputKey: string, loopVar: string): SkillInstance {
  return eachOf(`[{{${outputKey}}}]`, loopVar, t('flow.templates.step.openAnswer'));
}

export function eachOf(input: string, loopVar: string, label: string): SkillInstance {
  return step('loop', { ...DEFAULT_SKILL_CONFIG.loop, input, loopVar, limitIterations: 'false' }, label);
}

export function stopWhen(t: Translate, left: string, operator: IfOperator, right: string, labelKey: string, stopLabelKey: string): SkillInstance[] {
  return [
    step('if', { left, operator, right }, t(labelKey)),
    step('stop', { value: '' }, t(stopLabelKey)),
    step('end_if', {}, t('flow.skill.end_if')),
  ];
}

export function recipientGuard(t: Translate): SkillInstance {
  return step('stop', { value: '{{var.chatId}}' }, t('flow.templates.step.needRecipient'), '');
}

export function textVar(key: string, t: Translate, required = true, multiline = false): FlowVariable {
  return {
    key,
    type: 'text',
    label: t(`flow.templates.var.${key}.label`),
    question: t(`flow.templates.var.${key}.question`),
    hint: t(`flow.templates.var.${key}.hint`),
    value: '',
    required,
    ...(multiline ? { multiline: true } : {}),
  };
}

export function feedVar(key: string, t: Translate): FlowVariable {
  return {
    key,
    type: 'feed',
    label: t(`flow.templates.var.${key}.label`),
    question: t(`flow.templates.var.${key}.question`),
    hint: t(`flow.templates.var.${key}.hint`),
    value: '',
    required: true,
  };
}

export function listSelectorVar(urlKey: string, t: Translate): FlowVariable {
  return {
    key: 'itemSelector',
    type: 'text',
    label: t('flow.templates.var.itemSelector.label'),
    question: t('flow.templates.var.itemSelector.question'),
    hint: t('flow.templates.var.itemSelector.hint'),
    value: '',
    required: true,
    pickTarget: 'list',
    pickUrlKey: urlKey,
    pickWriteKeys: { title: 'titleSelector', link: 'linkSelector' },
  };
}

export function derivedSelectorVar(key: string, t: Translate): FlowVariable {
  return {
    key,
    type: 'text',
    label: t(`flow.templates.var.${key}.label`),
    question: t(`flow.templates.var.${key}.question`),
    hint: t(`flow.templates.var.${key}.hint`),
    value: '',
    required: false,
    hiddenInSetup: true,
  };
}

export function numberVar(key: string, t: Translate, value: string): FlowVariable {
  return {
    key,
    type: 'number',
    label: t(`flow.templates.var.${key}.label`),
    question: t(`flow.templates.var.${key}.question`),
    hint: t(`flow.templates.var.${key}.hint`),
    value,
    required: true,
    min: '0',
  };
}

export function selectVar(key: string, t: Translate, options: FlowVariableOption[], value: string): FlowVariable {
  return {
    key,
    type: 'select',
    label: t(`flow.templates.var.${key}.label`),
    question: t(`flow.templates.var.${key}.question`),
    hint: t(`flow.templates.var.${key}.hint`),
    value,
    required: true,
    options,
  };
}

export function homeCurrencyFor(locale: string): string {
  if (locale === 'zh-TW') return 'TWD';
  if (locale === 'zh-CN') return 'CNY';
  return 'USD';
}

export function currencyOptions(t: Translate): FlowVariableOption[] {
  return COMMON_CURRENCIES.map((code) => ({ value: code, label: `${code} — ${t(`flow.currency.${code}`)}` }));
}

export function skipEmpty(condKey: string, t: Translate, left: string, operator: string, right = ''): SkillInstance[] {
  return [
    step('if', { left, operator, right }, t(condKey)),
    step('continue', {}, t('flow.skill.continue')),
    step('end_if', {}, t('flow.skill.end_if')),
  ];
}

export function whenSet(varKey: string, labelKey: string, t: Translate, ...inner: SkillInstance[]): SkillInstance[] {
  return [
    step('if', { left: `{{var.${varKey}}}`, operator: 'is_true', right: '' }, t(labelKey)),
    ...inner,
    step('end_if', {}, t('flow.skill.end_if')),
  ];
}

export function botPlatformVar(t: Translate): FlowVariable {
  return selectVar('botPlatform', t, [
    { value: 'telegram', label: t('flow.skill.bot.platform.telegram') },
    { value: 'line', label: t('flow.skill.bot.platform.line') },
  ], 'telegram');
}

const X_POST_HEADER = '**[{{post.name}} ({{post.author}})]({{post.link}})** · {{post.date}}';

export function xPostMessage(t: Translate, body: string, labelKey: string, outputKey: string): SkillInstance {
  return step('bot', {
    platform: '{{var.botPlatform}}',
    chatIds: '{{var.chatId}}',
    message: `${X_POST_HEADER}\n\n${body}`,
    attachment: '{{post.image}}',
    attachmentType: 'auto',
    emitFailFlag: 'true',
  }, t(labelKey), outputKey);
}

export function pttVariables(t: Translate, board: string, score: string): FlowVariable[] {
  return [
    { ...textVar('pttBoard', t, false), value: board, placeholder: board },
    { ...numberVar('pttScore', t, score), required: false, min: '1', max: '100' },
    { ...botPlatformVar(t), required: false },
    { ...chatVar(t), platformKey: 'botPlatform' },
  ];
}

export function pttBoardStep(t: Translate): SkillInstance {
  return step('ptt_board', {
    ...DEFAULT_SKILL_CONFIG.ptt_board, board: '{{var.pttBoard}}', scoreMode: 'push', score: '{{var.pttScore}}',
  }, t('flow.templates.ptt.step.board'), 'ptt_1');
}

export function pttMessage(t: Translate, message: string, attachment: string, labelKey: string, outputKey: string, preview = ''): SkillInstance {
  return step('bot', {
    platform: '{{var.botPlatform}}',
    chatIds: '{{var.chatId}}',
    message,
    attachment,
    attachmentType: 'auto',
    ...(preview ? { preview } : {}),
    emitFailFlag: 'true',
  }, t(labelKey), outputKey);
}

export function lineChatVar(t: Translate): FlowVariable {
  return {
    key: 'lineChat',
    type: 'lineChat',
    label: t('flow.templates.var.lineChat.label'),
    question: t('flow.templates.var.lineChat.question'),
    hint: t('flow.templates.var.lineChat.hint'),
    value: '',
    required: true,
  };
}

export function dailyCron(hour: number, minute = 0): TriggerConfig {
  const trigger: TriggerConfig = {
    type: 'cron',
    scheduleMode: 'daily',
    scheduleHour: hour,
    scheduleMinute: minute,
    repeatWithinDay: false,
    repeatEveryUnit: 'hours',
    repeatEveryValue: 1,
    endHour: 23,
    endMinute: 59,
  };
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

export function timestamps(): { createdAt: string; updatedAt: string } {
  const now = new Date().toISOString();
  return { createdAt: now, updatedAt: now };
}
