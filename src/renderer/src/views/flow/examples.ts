import { FileOutput, Languages, Scale, ScrollText, Sunrise, WandSparkles, type LucideIcon } from 'lucide-react';
import { BUILTIN_LYRICS_SERVER_ID } from '../../../../shared/builtinConnectors';
import { buildFlowCronExpression } from '../../../../shared/flowSchedule';
import { siteConnectorServerId } from '../../../../shared/siteConnectors';
import { COMMON_CURRENCIES } from '../../../../shared/currencies';
import { BOT_PLATFORMS, PROVIDER_URLS } from '../../../../shared/types';
import type {
  FlowDefinition, FlowVariable, FlowVariableOption, MessageSourcePlatform, SkillInstance, SkillType, TriggerConfig,
} from '../../../../shared/types';
import { DEFAULT_SKILL_CONFIG } from '../../../../shared/flowSkillSchema';
import { APP_WATCH_KIND_CODE, currencyPartCode, NETFLIX_EPISODE_CODE, NETFLIX_LATEST_CODE, TESTFLIGHT_STATUS_CODE } from '../../../../shared/flowTemplateCode';
import {
  languageDisplayName,
  promptLanguageName,
  sortedTranslateLanguages,
  uiTargetLanguage,
} from '../../../../shared/translateLanguages';
import {
  COUNCIL_MEMBERS,
  FILE_SUMMARY_DOC_REF,
  articleBriefingPrompt,
  askPrompt,
  councilMemberPrompt,
  councilSynthesisPrompt,
  fileSummaryPrompt,
  lineAlertPrompt,
  lineDigestPrompt,
  telegramDigestPrompt,
  lineTodayPrompt,
  lineTopicsPrompt,
  lineWeeklyPrompt,
  mailDigestPrompt,
  mailWatchPrompt,
  morningBriefPrompt,
  NO_CHANGE_MARK,
  pageChangePrompt,
  pushesAnalyzePrompt,
  selectionPolishPrompt,
  selectionSummaryPrompt,
  selectionTranslatePrompt,
  stockQuotePrompt,
  stockWatchPrompt,
  summarizeUrlPrompt,
  xPostExplainPrompt,
  youtubeSummaryPrompt,
  ytCommandPrompt,
} from './templatePrompts';

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

type Translate = (key: string) => string;

export type TemplateCategory = 'hotkey' | 'file' | 'brief' | 'follow' | 'chats' | 'command';

export type TemplateHue =
  | 'green' | 'red' | 'orange' | 'yellow' | 'blue' | 'cyan' | 'teal' | 'violet' | 'pink' | 'indigo';

export interface FlowTemplate {
  key: string;
  category: TemplateCategory;
  titleKey: string;
  descKey: string;
  primarySkill: SkillType;
  hue: TemplateHue;
  icon?: LucideIcon;
  command?: string;
  hotkey?: string;
  setupCount: number;
  build: (t: Translate, locale: string) => FlowDefinition;
}

function step(type: SkillType, config: Record<string, string>, label: string, outputKey = ''): SkillInstance {
  return { id: makeId(), type, label, config, outputKey };
}

function llmConfig(prompt: string, extra: Record<string, string> = {}): Record<string, string> {
  return { ...DEFAULT_SKILL_CONFIG.llm, prompt, provider: PROVIDER_URLS.gemini, ...extra };
}

function weekdayCron(hour: number, minute = 0): TriggerConfig {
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

function intervalCron(value: number, unit: 'minutes' | 'hours' = 'minutes'): TriggerConfig {
  const trigger: TriggerConfig = {
    type: 'cron',
    scheduleMode: 'interval',
    intervalUnit: unit,
    intervalValue: value,
  };
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

function hourlyWeekdayCron(startHour: number, endHour: number): TriggerConfig {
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

function monthlyCron(days: number[], hour: number, minute = 0): TriggerConfig {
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

function singleWeekdayCron(weekday: number, hour: number, minute = 0): TriggerConfig {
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

function commandTriggers(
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

function replyStep(t: Translate): SkillInstance {
  return step('bot', {
    chatId: '{{bot.triggerChatId}}',
    message: '{{llm_1}}',
    attachment: '',
    attachmentType: 'auto',
    emitFailFlag: 'true',
  }, t('flow.templates.step.reply'), 'bot_1');
}

function chatVar(t: Translate): FlowVariable {
  return {
    key: 'chatId',
    type: 'chat',
    label: t('flow.templates.var.chatId.label'),
    question: t('flow.templates.var.chatId.question'),
    hint: t('flow.templates.var.chatId.hint'),
    value: '',
  };
}

function recipientGuard(t: Translate): SkillInstance {
  return step('stop', { value: '{{var.chatId}}' }, t('flow.templates.step.needRecipient'), '');
}

const FX_LOOKUP_CODE = [
  "const raw = (vars['var.fxPairs'] || '');",
  'const NL = String.fromCharCode(10);',
  'const cache = {};',
  'const ratesFor = async (b) => {',
  '  if (!(b in cache)) {',
  "    try { const r = await fetch('https://open.er-api.com/v6/latest/' + b); const j = await r.json(); cache[b] = (j && j.rates) || {}; }",
  '    catch (e) { cache[b] = {}; }',
  '  }',
  '  return cache[b];',
  '};',
  'const out = [];',
  'for (const line of raw.split(NL).map((s) => s.trim()).filter(Boolean)) {',
  '  const parts = line.split(/[^A-Za-z]+/).filter(Boolean);',
  '  if (parts.length < 2) continue;',
  '  const base = parts[0].toUpperCase();',
  '  const target = parts[1].toUpperCase();',
  '  const rate = (await ratesFor(base))[target];',
  "  out.push(typeof rate === 'number' ? ('1 ' + base + ' = ' + Number(rate.toFixed(4)) + ' ' + target) : (base + ' -> ' + target + ': N/A'));",
  '}',
  'return out.join(NL);',
].join('\n');

const MD_TOKEN_SCAN = [
  "const mdRaw = String(vars['input'] || '');",
  'const mdWs = [String.fromCharCode(32), String.fromCharCode(10), String.fromCharCode(9), String.fromCharCode(13)];',
  'let mdStart = 0;',
  'while (mdStart < mdRaw.length && mdWs.indexOf(mdRaw[mdStart]) >= 0) mdStart++;',
  'let mdEnd = mdStart;',
  'while (mdEnd < mdRaw.length && mdWs.indexOf(mdRaw[mdEnd]) < 0) mdEnd++;',
  'const mdFirst = mdRaw.slice(mdStart, mdEnd).toLowerCase();',
  "const mdFlat = mdFirst.split('').filter(function (c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'); }).join('');",
  "const mdZip = mdFlat.indexOf('zip') === 0;",
  'const mdBase = mdZip ? mdFlat.slice(3) : mdFlat;',
  "const mdIsLink = mdBase === 'text' || mdBase === 'link' || mdBase === 'url';",
  "const mdIsFormat = mdIsLink || mdBase === 'pdf' || mdBase === 'png' || mdBase === 'webp' || (mdZip && mdBase === '');",
].join('\n');

export const MD_FORMAT_CODE = [
  MD_TOKEN_SCAN,
  "if (!mdIsFormat) return 'pdf';",
  "if (mdIsLink) return 'text';",
  "if (mdBase === '') return 'zippdf';",
  "return mdZip ? ('zip' + mdBase) : mdBase;",
].join('\n');

export const MD_BODY_CODE = [
  MD_TOKEN_SCAN,
  'if (!mdIsFormat) return mdRaw;',
  'let mdRest = mdEnd;',
  'while (mdRest < mdRaw.length && mdWs.indexOf(mdRaw[mdRest]) >= 0) mdRest++;',
  'return mdRaw.slice(mdRest);',
].join('\n');

function textVar(key: string, t: Translate, required = true, multiline = false): FlowVariable {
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

function feedVar(key: string, t: Translate): FlowVariable {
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

function listSelectorVar(urlKey: string, t: Translate): FlowVariable {
  return {
    key: 'itemSelector',
    type: 'text',
    label: t('flow.templates.var.itemSelector.label'),
    question: t('flow.templates.var.itemSelector.question'),
    hint: t('flow.templates.var.itemSelector.hint'),
    value: '',
    required: false,
    pickTarget: 'list',
    pickUrlKey: urlKey,
    pickWriteKeys: { title: 'titleSelector', link: 'linkSelector' },
  };
}

function derivedSelectorVar(key: string, t: Translate): FlowVariable {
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

function numberVar(key: string, t: Translate, value: string): FlowVariable {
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

function selectVar(key: string, t: Translate, options: FlowVariableOption[], value: string): FlowVariable {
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

function homeCurrencyFor(locale: string): string {
  if (locale === 'zh-TW') return 'TWD';
  if (locale === 'zh-CN') return 'CNY';
  return 'USD';
}

function currencyOptions(t: Translate): FlowVariableOption[] {
  return COMMON_CURRENCIES.map((code) => ({ value: code, label: `${code} — ${t(`flow.currency.${code}`)}` }));
}

export const FOREX_GATE_CODE = [
  'const rate = parseFloat("{{forex_1.rate}}");',
  'const target = parseFloat("{{var.targetPrice}}");',
  'const risingAlert = "{{var.direction}}" === "above";',
  'if (!isFinite(rate) || !isFinite(target)) return "";',
  'return (risingAlert ? rate >= target : rate <= target) ? "hit" : "";',
].join('\n');

export { APP_WATCH_KIND_CODE, currencyPartCode, TESTFLIGHT_STATUS_CODE };

function pageChangeGateCode(failedText: string): string {
  return [
    "if (String(vars['llm_1.isFailed'] || '') === '1') {",
    `  return String(vars['changed_1.isFirstRun'] || '') === '1' ? '' : ${JSON.stringify(failedText)};`,
    '}',
    "const reply = String(vars['llm_1'] || '').trim();",
    `return reply.replace(/[^A-Za-z]/g, '').toUpperCase() === ${JSON.stringify(NO_CHANGE_MARK.replace(/[^A-Za-z]/g, ''))} ? '' : reply;`,
  ].join('\n');
}

function skipEmpty(condKey: string, t: Translate, left: string, operator: string, right = ''): SkillInstance[] {
  return [
    step('if', { left, operator, right }, t(condKey)),
    step('continue', {}, t('flow.skill.continue')),
    step('end_if', {}, t('flow.skill.end_if')),
  ];
}

function whenSet(varKey: string, labelKey: string, t: Translate, ...inner: SkillInstance[]): SkillInstance[] {
  return [
    step('if', { left: `{{var.${varKey}}}`, operator: 'is_true', right: '' }, t(labelKey)),
    ...inner,
    step('end_if', {}, t('flow.skill.end_if')),
  ];
}

function botPlatformVar(t: Translate): FlowVariable {
  return selectVar('botPlatform', t, [
    { value: 'telegram', label: t('flow.skill.bot.platform.telegram') },
    { value: 'line', label: t('flow.skill.bot.platform.line') },
  ], 'telegram');
}

const X_POST_HEADER = '**[{{post.name}} ({{post.author}})]({{post.link}})** · {{post.date}}';

function xPostMessage(t: Translate, body: string, labelKey: string, outputKey: string): SkillInstance {
  return step('bot', {
    platform: '{{var.botPlatform}}',
    chatIds: '{{var.chatId}}',
    message: `${X_POST_HEADER}\n\n${body}`,
    attachment: '{{post.image}}',
    attachmentType: 'auto',
    emitFailFlag: 'true',
  }, t(labelKey), outputKey);
}

function pttVariables(t: Translate, board: string, score: string): FlowVariable[] {
  return [
    { ...textVar('pttBoard', t, false), value: board, placeholder: board },
    { ...numberVar('pttScore', t, score), required: false, min: '1', max: '100' },
    { ...botPlatformVar(t), required: false },
    { ...chatVar(t), platformKey: 'botPlatform' },
  ];
}

function pttBoardStep(t: Translate): SkillInstance {
  return step('ptt_board', {
    ...DEFAULT_SKILL_CONFIG.ptt_board, board: '{{var.pttBoard}}', scoreMode: 'push', score: '{{var.pttScore}}',
  }, t('flow.templates.ptt.step.board'), 'ptt_1');
}

function pttMessage(t: Translate, message: string, attachment: string, labelKey: string, outputKey: string, preview = ''): SkillInstance {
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

function lineChatVar(t: Translate): FlowVariable {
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

function dailyCron(hour: number, minute = 0): TriggerConfig {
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

function timestamps(): { createdAt: string; updatedAt: string } {
  const now = new Date().toISOString();
  return { createdAt: now, updatedAt: now };
}

function forwardTemplate(key: string, source: MessageSourcePlatform, hue: TemplateHue): FlowTemplate {
  const stem = source === 'lineSelf' ? 'lineForward' : 'telegramForward';
  return {
    key,
    category: 'chats',
    titleKey: `flow.templates.${stem}`,
    descKey: `flow.templates.${stem}.desc`,
    primarySkill: 'bot',
    hue,
    setupCount: 3,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t(`flow.templates.${stem}`),
      description: t(`flow.templates.${stem}.desc`),
      enabled: false,
      trigger: { type: 'message', messagePlatform: source, messageChats: [], messageKeyword: '' },
      variables: [
        {
          ...selectVar('botPlatform', t, BOT_PLATFORMS.map((p) => ({ value: p, label: t(`flow.skill.bot.platform.${p}`) })), 'telegram'),
          question: t('flow.templates.forward.var.botPlatform.question'),
        },
        {
          ...chatVar(t),
          question: t('flow.templates.forward.var.chatId.question'),
          hint: t('flow.templates.forward.var.chatId.hint'),
          required: true,
          platformKey: 'botPlatform',
        },
      ],
      steps: [
        step('bot', {
          ...DEFAULT_SKILL_CONFIG.bot,
          platform: '{{var.botPlatform}}',
          chatIds: '{{var.chatId}}',
          message: '**{{message.chat}}**\n{{message}}',
          attachment: '{{message.files}}',
        }, t('flow.templates.forward.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  };
}

const SELECTION_HOTKEYS = {
  translate: 'CommandOrControl+Alt+T',
  polish: 'CommandOrControl+Alt+P',
  summary: 'CommandOrControl+Alt+R',
} as const;

function selectionSteps(t: Translate, stem: string, prompt: string): SkillInstance[] {
  return [
    step('if', { left: '{{selection}}', operator: 'is_empty', right: '' }, t('flow.templates.selection.step.ifEmpty')),
    step('notify', {
      title: t('flow.templates.selection.notify.empty.title'),
      body: t('flow.templates.selection.notify.empty.body'),
    }, t('flow.templates.selection.step.tellEmpty')),
    step('stop', { value: '{{selection}}' }, t('flow.templates.selection.step.stopEmpty')),
    step('end_if', {}, t('flow.skill.end_if')),
    step('llm', llmConfig(prompt), t(`flow.templates.${stem}.step.llm`), 'llm_1'),
    step('clipboard', { action: 'write', text: '{{llm_1}}' }, t('flow.templates.selection.step.copy'), 'clip_1'),
    step('notify', { title: t(`flow.templates.${stem}.notify.title`), body: '{{llm_1}}' }, t('flow.templates.selection.step.notify')),
  ];
}

function targetLanguageVar(t: Translate, locale: string): FlowVariable {
  const options = sortedTranslateLanguages(locale)
    .map((tag) => ({ value: promptLanguageName(tag), label: languageDisplayName(tag, locale) }));
  return { ...selectVar('targetLanguage', t, options, promptLanguageName(uiTargetLanguage(locale))), required: false };
}

interface SelectionTemplateSpec {
  key: string;
  stem: string;
  hotkey: string;
  icon: LucideIcon;
  prompt: (locale: string) => string;
  variables?: (t: Translate, locale: string) => FlowVariable[];
  setupCount?: number;
}

function selectionTemplate(spec: SelectionTemplateSpec): FlowTemplate {
  const { key, stem, hotkey, icon, prompt, variables = () => [], setupCount = 0 } = spec;
  return {
    key,
    category: 'hotkey',
    titleKey: `flow.templates.${stem}`,
    descKey: `flow.templates.${stem}.desc`,
    primarySkill: 'llm',
    hue: 'pink',
    icon,
    hotkey,
    setupCount,
    build: (t, locale): FlowDefinition => {
      const vars = variables(t, locale);
      return {
        id: makeId(),
        name: t(`flow.templates.${stem}`),
        description: t(`flow.templates.${stem}.desc`),
        enabled: false,
        trigger: { type: 'hotkey', keys: hotkey },
        ...(vars.length > 0 ? { variables: vars } : {}),
        steps: selectionSteps(t, stem, prompt(locale)),
        ...timestamps(),
      };
    },
  };
}

export const FILE_SUMMARY_PATTERN = '*.pdf; *.txt; *.md';

export function fileSummarySuffix(t: Translate): string {
  return `.${t('flow.templates.fileSummary.suffix')}.md`;
}

export const FLOW_TEMPLATES: FlowTemplate[] = [
  selectionTemplate({
    key: 'sel_translate',
    stem: 'selTranslate',
    hotkey: SELECTION_HOTKEYS.translate,
    icon: Languages,
    prompt: selectionTranslatePrompt,
    variables: (t, locale) => [targetLanguageVar(t, locale)],
    setupCount: 1,
  }),
  selectionTemplate({
    key: 'sel_polish',
    stem: 'selPolish',
    hotkey: SELECTION_HOTKEYS.polish,
    icon: WandSparkles,
    prompt: selectionPolishPrompt,
  }),
  selectionTemplate({
    key: 'sel_summary',
    stem: 'selSummary',
    hotkey: SELECTION_HOTKEYS.summary,
    icon: ScrollText,
    prompt: selectionSummaryPrompt,
  }),
  {
    key: 'file_summary',
    category: 'file',
    titleKey: 'flow.templates.fileSummary',
    descKey: 'flow.templates.fileSummary.desc',
    primarySkill: 'file_read',
    hue: 'yellow',
    setupCount: 1,
    build: (t, locale): FlowDefinition => {
      const suffix = fileSummarySuffix(t);
      return {
        id: makeId(),
        name: t('flow.templates.fileSummary'),
        description: t('flow.templates.fileSummary.desc'),
        enabled: false,
        trigger: { type: 'file', watchFolder: '', watchPattern: FILE_SUMMARY_PATTERN, watchSubfolders: false },
        steps: [
          step('if', { left: '{{file.name}}', operator: 'contains', right: suffix }, t('flow.templates.fileSummary.step.ifOwn')),
          step('stop', { value: '' }, t('flow.templates.fileSummary.step.skipOwn')),
          step('end_if', {}, t('flow.skill.end_if')),
          step('file_read', { path: '{{file}}' }, t('flow.templates.fileSummary.step.read'), 'doc_1'),
          step('stop', { value: FILE_SUMMARY_DOC_REF }, t('flow.templates.fileSummary.step.stopEmpty')),
          step('llm', llmConfig(fileSummaryPrompt(locale)), t('flow.templates.fileSummary.step.llm'), 'llm_1'),
          step('file_write', { folder: '', filename: `{{file}}${suffix}`, content: '{{llm_1}}' }, t('flow.templates.fileSummary.step.write')),
          step('notify', { title: `${t('flow.templates.fileSummary.notify.title')} · {{file.name}}`, body: '{{llm_1}}' }, t('flow.templates.fileSummary.step.notify')),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'line_digest',
    category: 'chats',
    titleKey: 'flow.templates.lineDigest',
    descKey: 'flow.templates.lineDigest.desc',
    primarySkill: 'line_read',
    hue: 'green',
    setupCount: 2,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.lineDigest'),
      description: t('flow.templates.lineDigest.desc'),
      enabled: false,
      trigger: dailyCron(9),
      variables: [lineChatVar(t), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('line_read', { chat: '{{var.lineChat}}', limit: '200', query: '', range: 'all', since: '', until: '', sinceLastRun: 'true' }, t('flow.templates.lineDigest.step.read'), 'line_1'),
        step('stop', { value: '{{line_1}}' }, t('flow.templates.step.stop_noNew')),
        step('llm', llmConfig(lineDigestPrompt(locale), { useMemory: 'true' }), t('flow.templates.lineDigest.step.llm'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'telegram_digest',
    category: 'chats',
    titleKey: 'flow.templates.telegramDigest',
    descKey: 'flow.templates.telegramDigest.desc',
    primarySkill: 'telegram_read',
    hue: 'cyan',
    setupCount: 1,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.telegramDigest'),
      description: t('flow.templates.telegramDigest.desc'),
      enabled: false,
      trigger: dailyCron(9),
      variables: [chatVar(t)],
      steps: [
        recipientGuard(t),
        step('telegram_read', { chat: '', range: 'last24h' }, t('flow.templates.telegramDigest.step.read'), 'tg_1'),
        step('stop', { value: '{{tg_1}}' }, t('flow.templates.step.stop_noNew')),
        step('llm', llmConfig(telegramDigestPrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.telegramDigest.step.llm'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  forwardTemplate('line_forward', 'lineSelf', 'green'),
  forwardTemplate('telegram_forward', 'telegram', 'cyan'),
  {
    key: 'line_alert',
    category: 'chats',
    titleKey: 'flow.templates.lineAlert',
    descKey: 'flow.templates.lineAlert.desc',
    primarySkill: 'line_read',
    hue: 'green',
    setupCount: 2,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.lineAlert'),
      description: t('flow.templates.lineAlert.desc'),
      enabled: false,
      trigger: intervalCron(30),
      variables: [textVar('keyword', t), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('line_read', { chat: '', limit: '50', query: '{{var.keyword}}', range: 'all', since: '', until: '', sinceLastRun: 'true' }, t('flow.templates.lineAlert.step.read'), 'line_1'),
        step('stop', { value: '{{line_1}}' }, t('flow.templates.step.stop_noNew')),
        step('llm', llmConfig(lineAlertPrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.lineAlert.step.llm'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'line_weekly',
    category: 'chats',
    titleKey: 'flow.templates.lineWeekly',
    descKey: 'flow.templates.lineWeekly.desc',
    primarySkill: 'line_read',
    hue: 'green',
    setupCount: 2,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.lineWeekly'),
      description: t('flow.templates.lineWeekly.desc'),
      enabled: false,
      trigger: singleWeekdayCron(5, 17),
      variables: [lineChatVar(t), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('line_read', { chat: '{{var.lineChat}}', limit: '400', query: '', range: 'last7d', since: '', until: '', sinceLastRun: 'false' }, t('flow.templates.lineWeekly.step.read'), 'line_1'),
        step('stop', { value: '{{line_1}}' }, t('flow.templates.lineWeekly.step.stop')),
        step('llm', llmConfig(lineWeeklyPrompt(locale)), t('flow.templates.lineWeekly.step.llm'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'cmd_line_topics',
    category: 'command',
    titleKey: 'flow.templates.lineTopics',
    descKey: 'flow.templates.lineTopics.desc',
    primarySkill: 'line_read',
    hue: 'green',
    command: 'linetopics',
    setupCount: 0,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('linetopics', 'flow.templates.lineTopics.desc', t, 'admins');
      return {
        id: makeId(),
        name: t('flow.templates.lineTopics'),
        description: t('flow.templates.lineTopics.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('stop', { value: '{{input}}' }, t('flow.templates.lineTopics.step.needChat')),
          step('line_read', { chat: '{{input}}', limit: '100', query: '', range: 'all', since: '', until: '', sinceLastRun: 'false' }, t('flow.templates.lineTopics.step.read'), 'line_1'),
          step('stop', { value: '{{line_1}}' }, t('flow.templates.lineTopics.step.stop')),
          step('llm', llmConfig(lineTopicsPrompt(locale)), t('flow.templates.lineTopics.step.llm'), 'llm_1'),
          replyStep(t),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'cmd_line_today',
    category: 'command',
    titleKey: 'flow.templates.lineToday',
    descKey: 'flow.templates.lineToday.desc',
    primarySkill: 'line_read',
    hue: 'green',
    command: 'lineday',
    setupCount: 0,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('lineday', 'flow.templates.lineToday.desc', t, 'admins');
      return {
        id: makeId(),
        name: t('flow.templates.lineToday'),
        description: t('flow.templates.lineToday.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('stop', { value: '{{input}}' }, t('flow.templates.lineToday.step.needChat')),
          step('line_read', { chat: '{{input}}', limit: '200', query: '', range: 'today', since: '', until: '', sinceLastRun: 'false' }, t('flow.templates.lineToday.step.read'), 'line_1'),
          step('llm', llmConfig(lineTodayPrompt(locale)), t('flow.templates.lineToday.step.llm'), 'llm_1'),
          replyStep(t),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'rss_telegram',
    category: 'follow',
    titleKey: 'flow.templates.rss',
    descKey: 'flow.templates.rss.desc',
    primarySkill: 'rss',
    hue: 'orange',
    setupCount: 3,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.rss'),
      description: t('flow.templates.rss.desc'),
      enabled: false,
      trigger: weekdayCron(8),
      variables: [feedVar('feedUrl', t), textVar('skipRules', t, false, true), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('rss', { url: '{{var.feedUrl}}', skip: '{{var.skipRules}}' }, t('flow.templates.rss.step.feed'), 'rss_1'),
        step('stop', { value: '{{rss_1}}' }, t('flow.templates.step.stop_noNew')),
        step('loop', { input: '{{rss_1}}', loopVar: 'item', limitIterations: 'true', maxIterations: '5' }, t('flow.templates.rss.step.loop'), 'loop_1'),
        step('browser', { url: '{{item.link}}', includeImage: 'true', emitFailFlag: 'true' }, t('flow.templates.rss.step.article'), 'browser_1'),
        ...skipEmpty('flow.templates.rss.step.skipEmpty', t, '{{browser_1}}', 'is_empty'),
        step('llm', llmConfig(articleBriefingPrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.rss.step.llm'), 'llm_1'),
        ...skipEmpty('flow.templates.rss.step.skipFailed', t, '{{llm_1.isFailed}}', 'equals', '1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '{{browser_1.image}}', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.step.bot'), 'bot_1'),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'youtube_subs',
    category: 'follow',
    titleKey: 'flow.templates.ytSubs',
    descKey: 'flow.templates.ytSubs.desc',
    primarySkill: 'youtube_subs',
    hue: 'red',
    setupCount: 2,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.ytSubs'),
      description: t('flow.templates.ytSubs.desc'),
      enabled: false,
      trigger: intervalCron(10),
      variables: [textVar('channels', t, true, true), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('youtube_subs', { channels: '{{var.channels}}', perChannel: '3', skipShorts: 'true' }, t('flow.templates.ytSubs.step.subs'), 'ytsubs_1'),
        step('stop', { value: '{{ytsubs_1}}' }, t('flow.templates.step.stop_noNew')),
        step('loop', { input: '{{ytsubs_1}}', loopVar: 'video', limitIterations: 'true', maxIterations: '5' }, t('flow.templates.ytSubs.step.loop'), 'loop_1'),
        step('youtube', { url: '{{video.link}}' }, t('flow.templates.ytSubs.step.transcript'), 'yt_1'),
        ...skipEmpty('flow.templates.ytSubs.step.skipNoCaption', t, '{{yt_1.transcript}}', 'is_empty'),
        step('llm', llmConfig(youtubeSummaryPrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.ytSubs.step.llm'), 'llm_1'),
        ...skipEmpty('flow.templates.rss.step.skipFailed', t, '{{llm_1.isFailed}}', 'equals', '1'),
        step('bot', { chatId: '{{var.chatId}}', message: '**[{{video.title}}]({{video.link}})**\n\n{{llm_1}}', attachment: '{{video.image}}', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.step.bot'), 'bot_1'),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'youtube_mp3',
    category: 'follow',
    titleKey: 'flow.templates.ytMp3',
    descKey: 'flow.templates.ytMp3.desc',
    primarySkill: 'youtube_download',
    hue: 'red',
    setupCount: 2,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.ytMp3'),
      description: t('flow.templates.ytMp3.desc'),
      enabled: false,
      trigger: dailyCron(7),
      variables: [textVar('channels', t, true, true), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('youtube_subs', { channels: '{{var.channels}}', perChannel: '3', skipShorts: 'true' }, t('flow.templates.ytSubs.step.subs'), 'ytsubs_1'),
        step('stop', { value: '{{ytsubs_1}}' }, t('flow.templates.step.stop_noNew')),
        step('loop', { input: '{{ytsubs_1}}', loopVar: 'video', limitIterations: 'true', maxIterations: '5' }, t('flow.templates.ytSubs.step.loop'), 'loop_1'),
        step('youtube_download', { url: '{{video.link}}', quality: 'mp3', destination: 'telegram', folder: '', emitFailFlag: 'true' }, t('flow.templates.ytMp3.step.download'), 'dl_1'),
        ...skipEmpty('flow.templates.ytMp3.step.skipFailed', t, '{{dl_1.isFailed}}', 'equals', '1'),
        step('if', { left: '{{dl_1.savedLocally}}', operator: 'equals', right: '1' }, t('flow.templates.ytMp3.step.ifSaved')),
        step('bot', { chatId: '{{var.chatId}}', message: '**[{{video.title}}]({{video.link}})**\n\n{{dl_1.summary}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.ytMp3.step.sendSaved'), 'bot_saved'),
        step('continue', {}, t('flow.skill.continue')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('bot', { chatId: '{{var.chatId}}', message: '**[{{video.title}}]({{video.link}})**', attachment: '{{dl_1}}', attachmentType: 'audio', emitFailFlag: 'true' }, t('flow.templates.ytMp3.step.sendAudio'), 'bot_1'),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'x_watch',
    category: 'follow',
    titleKey: 'flow.templates.xWatch',
    descKey: 'flow.templates.xWatch.desc',
    primarySkill: 'x_posts',
    hue: 'indigo',
    setupCount: 4,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.xWatch'),
      description: t('flow.templates.xWatch.desc'),
      enabled: false,
      trigger: intervalCron(30),
      variables: [
        { ...textVar('xAccounts', t, true, true), placeholder: '@nasa\n@github' },
        selectVar('xMode', t, [
          { value: 'explain', label: t('flow.templates.var.xMode.explain') },
          { value: 'plain', label: t('flow.templates.var.xMode.plain') },
        ], 'explain'),
        botPlatformVar(t),
        { ...chatVar(t), platformKey: 'botPlatform' },
      ],
      steps: [
        recipientGuard(t),
        step('x_posts', { accounts: '{{var.xAccounts}}', perAccount: '5' }, t('flow.templates.xWatch.step.posts'), 'xposts_1'),
        step('stop', { value: '{{xposts_1}}' }, t('flow.templates.step.stop_noNew')),
        step('loop', { input: '{{xposts_1}}', loopVar: 'post', limitIterations: 'true', maxIterations: '10' }, t('flow.templates.xWatch.step.loop'), 'loop_1'),
        step('if', { left: '{{var.xMode}}', operator: 'equals', right: 'explain' }, t('flow.templates.xWatch.step.ifExplain')),
        step('llm', llmConfig(xPostExplainPrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.xWatch.step.llm'), 'llm_1'),
        step('if', { left: '{{llm_1.isFailed}}', operator: 'not_equals', right: '1' }, t('flow.templates.xWatch.step.ifExplained')),
        xPostMessage(t, '{{llm_1}}', 'flow.templates.xWatch.step.sendExplained', 'bot_1'),
        step('continue', {}, t('flow.skill.continue')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('end_if', {}, t('flow.skill.end_if')),
        xPostMessage(t, '{{post.text}}', 'flow.templates.xWatch.step.sendPost', 'bot_2'),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'ptt_hot',
    category: 'follow',
    titleKey: 'flow.templates.pttHot',
    descKey: 'flow.templates.pttHot.desc',
    primarySkill: 'ptt_board',
    hue: 'violet',
    setupCount: 4,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.pttHot'),
      description: t('flow.templates.pttHot.desc'),
      enabled: false,
      trigger: intervalCron(10),
      variables: pttVariables(t, 'Gossiping', '80'),
      steps: [
        recipientGuard(t),
        pttBoardStep(t),
        step('stop', { value: '{{ptt_1}}' }, t('flow.templates.step.stop_noNew')),
        step('loop', { input: '{{ptt_1}}', loopVar: 'post', limitIterations: 'true', maxIterations: '5' }, t('flow.templates.ptt.step.loop'), 'loop_1'),
        step('x_media', { input: '{{post.link}}', destination: '{{var.botPlatform}}', folder: '', reader: '', emitFailFlag: 'true' }, t('flow.templates.pttHot.step.read'), 'xm'),
        ...skipEmpty('flow.templates.ptt.step.skipUnread', t, '{{xm.isFailed}}', 'equals', '1'),
        step('if', { left: '{{xm.overflow}}', operator: 'is_true', right: '' }, t('flow.templates.pttHot.step.ifLong')),
        pttMessage(t, '{{xm.overflow}}', '', 'flow.templates.pttHot.step.sendText', 'bot_text'),
        step('end_if', {}, t('flow.skill.end_if')),
        pttMessage(t, '{{xm.caption}}', '{{xm}}', 'flow.templates.pttHot.step.send', 'bot_1', '{{xm.previews}}'),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'ptt_analyze',
    category: 'follow',
    titleKey: 'flow.templates.pttAnalyze',
    descKey: 'flow.templates.pttAnalyze.desc',
    primarySkill: 'ptt_board',
    hue: 'violet',
    setupCount: 4,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.pttAnalyze'),
      description: t('flow.templates.pttAnalyze.desc'),
      enabled: false,
      trigger: dailyCron(12),
      variables: pttVariables(t, 'Lifeismoney', '20'),
      steps: [
        recipientGuard(t),
        pttBoardStep(t),
        step('stop', { value: '{{ptt_1}}' }, t('flow.templates.step.stop_noNew')),
        step('loop', { input: '{{ptt_1}}', loopVar: 'post', limitIterations: 'true', maxIterations: '5' }, t('flow.templates.ptt.step.loop'), 'loop_1'),
        step('x_thread', { url: '{{post.link}}', maxReplies: '1000', emitFailFlag: 'true' }, t('flow.templates.pttAnalyze.step.read'), 'xt'),
        ...skipEmpty('flow.templates.ptt.step.skipUnread', t, '{{xt.isFailed}}', 'equals', '1'),
        step('llm', llmConfig(pushesAnalyzePrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.pttAnalyze.step.llm'), 'llm_1'),
        ...skipEmpty('flow.templates.rss.step.skipFailed', t, '{{llm_1.isFailed}}', 'equals', '1'),
        pttMessage(t, '**{{post.title}}**\n{{post.link}}\n\n{{llm_1}}', '', 'flow.templates.pttAnalyze.step.send', 'bot_1'),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'morning_brief',
    category: 'brief',
    titleKey: 'flow.templates.morningBrief',
    descKey: 'flow.templates.morningBrief.desc',
    primarySkill: 'weather',
    hue: 'yellow',
    icon: Sunrise,
    setupCount: 4,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.morningBrief'),
      description: t('flow.templates.morningBrief.desc'),
      enabled: false,
      trigger: weekdayCron(7),
      variables: [
        textVar('city', t, false),
        textVar('symbols', t, false),
        { ...textVar('fxPairs', t, false, true), placeholder: 'USD/TWD\nEUR/JPY\nGBP/USD' },
        chatVar(t),
      ],
      steps: [
        recipientGuard(t),
        ...whenSet('city', 'flow.templates.morningBrief.ifWeather', t,
          step('weather', { location: '{{var.city}}', units: 'metric' }, t('flow.templates.step.weather'), 'weather_1')),
        ...whenSet('symbols', 'flow.templates.morningBrief.ifStock', t,
          step('stock', { symbol: '{{var.symbols}}' }, t('flow.templates.step.stock'), 'stock_1')),
        ...whenSet('fxPairs', 'flow.templates.morningBrief.ifForex', t,
          step('js', { code: FX_LOOKUP_CODE }, t('flow.templates.step.forexLookup'), 'fx_1')),
        step('calendar', { ...DEFAULT_SKILL_CONFIG.calendar, range: 'today', emitFailFlag: 'true' }, t('flow.templates.step.agenda'), 'agenda'),
        step('llm', llmConfig(morningBriefPrompt(locale)), t('flow.templates.step.brief'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'mail_digest',
    category: 'brief',
    titleKey: 'flow.templates.mailDigest',
    descKey: 'flow.templates.mailDigest.desc',
    primarySkill: 'mail_fetch',
    hue: 'red',
    setupCount: 1,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.mailDigest'),
      description: t('flow.templates.mailDigest.desc'),
      enabled: false,
      trigger: dailyCron(8),
      variables: [chatVar(t)],
      steps: [
        recipientGuard(t),
        step('mail_fetch', { ...DEFAULT_SKILL_CONFIG.mail_fetch, limit: '20' }, t('flow.templates.step.mailNew'), 'mail_1'),
        step('stop', { value: '{{mail_1}}' }, t('flow.templates.step.stop_noNew')),
        step('llm', llmConfig(mailDigestPrompt(locale)), t('flow.templates.step.brief'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'mail_watch',
    category: 'brief',
    titleKey: 'flow.templates.mailWatch',
    descKey: 'flow.templates.mailWatch.desc',
    primarySkill: 'mail_fetch',
    hue: 'red',
    setupCount: 3,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.mailWatch'),
      description: t('flow.templates.mailWatch.desc'),
      enabled: false,
      trigger: intervalCron(5),
      variables: [textVar('mailFrom', t, false), textVar('mailKeywords', t, false), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('mail_fetch', {
          ...DEFAULT_SKILL_CONFIG.mail_fetch, from: '{{var.mailFrom}}', keywords: '{{var.mailKeywords}}', limit: '5',
        }, t('flow.templates.step.mailMatching'), 'mail_1'),
        step('stop', { value: '{{mail_1}}' }, t('flow.templates.step.stop_noNew')),
        step('llm', llmConfig(mailWatchPrompt(locale)), t('flow.templates.step.mailAnalyze'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'stock_watch',
    category: 'brief',
    titleKey: 'flow.templates.stockWatch',
    descKey: 'flow.templates.stockWatch.desc',
    primarySkill: 'stock',
    hue: 'teal',
    setupCount: 2,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.stockWatch'),
      description: t('flow.templates.stockWatch.desc'),
      enabled: false,
      trigger: hourlyWeekdayCron(9, 16),
      variables: [textVar('symbols', t), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('stock', { symbol: '{{var.symbols}}' }, t('flow.templates.step.stock'), 'stock_1'),
        step('llm', llmConfig(stockWatchPrompt(locale)), t('flow.templates.step.brief'), 'llm_1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'forex_alert',
    category: 'brief',
    titleKey: 'flow.templates.forexAlert',
    descKey: 'flow.templates.forexAlert.desc',
    primarySkill: 'forex',
    hue: 'cyan',
    setupCount: 5,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.forexAlert'),
      description: t('flow.templates.forexAlert.desc'),
      enabled: false,
      trigger: hourlyWeekdayCron(8, 23),
      variables: [
        selectVar('baseCurrency', t, currencyOptions(t), 'USD'),
        selectVar('targetCurrency', t, currencyOptions(t), 'TWD'),
        selectVar('direction', t, [
          { value: 'below', label: t('flow.templates.var.direction.below') },
          { value: 'above', label: t('flow.templates.var.direction.above') },
        ], 'below'),
        numberVar('targetPrice', t, ''),
        chatVar(t),
      ],
      steps: [
        recipientGuard(t),
        step('forex', {
          base: '{{var.baseCurrency}}',
          target: '{{var.targetCurrency}}',
          amount: '',
          precision: '4',
        }, t('flow.templates.step.forex'), 'forex_1'),
        step('js', { code: FOREX_GATE_CODE }, t('flow.templates.step.alertGate'), 'gate_1'),
        step('on_change', { value: '{{gate_1}}' }, t('flow.templates.step.onlyOnce'), 'changed_1'),
        step('stop', { value: '{{changed_1}}' }, t('flow.templates.step.stopUnderThreshold')),
        step('bot', { chatId: '{{var.chatId}}', message: t('flow.templates.forexAlert.message'), attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'invoice_draw',
    category: 'brief',
    titleKey: 'flow.templates.invoiceDraw',
    descKey: 'flow.templates.invoiceDraw.desc',
    primarySkill: 'tw_invoice',
    hue: 'orange',
    setupCount: 1,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.invoiceDraw'),
      description: t('flow.templates.invoiceDraw.instructions'),
      enabled: false,
      trigger: monthlyCron([25, 26, 27], 15),
      variables: [{ ...chatVar(t), hint: t('flow.templates.invoiceDraw.recipientHint') }],
      steps: [
        step('tw_invoice', { ...DEFAULT_SKILL_CONFIG.tw_invoice }, t('flow.templates.invoiceDraw.step.fetch'), 'invoice_1'),
        step('text', { text: '{{invoice_1.text}}' }, t('flow.templates.invoiceDraw.step.result'), 'result_1'),
        step('stop', { value: '{{var.chatId}}' }, t('flow.templates.invoiceDraw.step.noRecipient')),
        step('on_change', { value: '{{invoice_1.period}}' }, t('flow.templates.invoiceDraw.step.onlyNew'), 'changed_1'),
        step('stop', { value: '{{changed_1}}' }, t('flow.templates.invoiceDraw.step.alreadyChecked')),
        step('bot', { chatId: '{{var.chatId}}', message: '{{invoice_1.text}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'page_change',
    category: 'follow',
    titleKey: 'flow.templates.pageChange',
    descKey: 'flow.templates.pageChange.desc',
    primarySkill: 'on_change',
    hue: 'blue',
    setupCount: 2,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.pageChange'),
      description: t('flow.templates.pageChange.desc'),
      enabled: false,
      trigger: intervalCron(3, 'hours'),
      variables: [
        textVar('pageUrl', t),
        { ...chatVar(t), hint: t('flow.templates.pageChange.var.chatId.hint') },
      ],
      steps: [
        step('browser', { url: '{{var.pageUrl}}', includeImage: 'false', emitFailFlag: 'false' }, t('flow.templates.step.fetchPage'), 'page_1'),
        step('stop', { value: '{{page_1}}' }, t('flow.templates.pageChange.step.stopEmpty')),
        step('on_change', { value: 'URL: {{var.pageUrl}}\n{{page_1}}', withDiff: 'true' }, t('flow.templates.pageChange.step.compare'), 'changed_1'),
        step('stop', { value: '{{changed_1}}' }, t('flow.templates.pageChange.step.stopSame')),
        step('llm', llmConfig(pageChangePrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.pageChange.step.llm'), 'llm_1'),
        step('js', { code: pageChangeGateCode(t('flow.templates.pageChange.llmFailed')) }, t('flow.templates.pageChange.step.filter'), 'msg'),
        step('stop', { value: '{{msg}}' }, t('flow.templates.pageChange.step.stopNoise')),
        step('if', { left: '{{var.chatId}}', operator: 'is_empty', right: '' }, t('flow.templates.pageChange.step.ifDesktop')),
        step('notify', {
          title: `${t('flow.templates.pageChange.notify.title')} · {{var.pageUrl}}`,
          body: '{{msg}}',
        }, t('flow.templates.pageChange.step.notify')),
        step('stop', { value: '{{var.chatId}}' }, t('flow.templates.pageChange.step.stopDesktop')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('bot', {
          chatId: '{{var.chatId}}',
          message: '{{msg}}\n\n{{var.pageUrl}}',
          attachment: '',
          attachmentType: 'auto',
          emitFailFlag: 'false',
        }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'app_watch',
    category: 'follow',
    titleKey: 'flow.templates.appWatch',
    descKey: 'flow.templates.appWatch.desc',
    primarySkill: 'app_store',
    hue: 'pink',
    setupCount: 2,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.appWatch'),
      description: t('flow.templates.appWatch.desc'),
      enabled: false,
      trigger: intervalCron(3, 'hours'),
      variables: [textVar('appQuery', t), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('app_store', { query: '{{var.appQuery}}', store: '', country: '' }, t('flow.templates.appWatch.step.read'), 'app_1'),
        step('text', { text: t('flow.templates.appWatch.watched') }, t('flow.templates.appWatch.step.watched'), 'watch_1'),
        step('on_change', { value: '{{watch_1}}', withDiff: 'true' }, t('flow.templates.appWatch.step.compare'), 'changed_1'),
        step('stop', { value: '{{changed_1}}' }, t('flow.templates.appWatch.step.stopSame')),
        step('js', { code: APP_WATCH_KIND_CODE }, t('flow.templates.appWatch.step.kind'), 'kind_1'),
        step('if', { left: '{{kind_1}}', operator: 'equals', right: 'first' }, t('flow.templates.appWatch.step.ifFirst')),
        step('bot', { chatId: '{{var.chatId}}', message: t('flow.templates.appWatch.message.first'), attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
        step('end_if', {}, t('flow.skill.end_if')),
        step('if', { left: '{{kind_1}}', operator: 'equals', right: 'version' }, t('flow.templates.appWatch.step.ifVersion')),
        step('bot', { chatId: '{{var.chatId}}', message: t('flow.templates.appWatch.message.version'), attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_2'),
        step('end_if', {}, t('flow.skill.end_if')),
        step('if', { left: '{{kind_1}}', operator: 'equals', right: 'price' }, t('flow.templates.appWatch.step.ifPrice')),
        step('bot', { chatId: '{{var.chatId}}', message: t('flow.templates.appWatch.message.price'), attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_3'),
        step('end_if', {}, t('flow.skill.end_if')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'price_watch',
    category: 'follow',
    titleKey: 'flow.templates.priceWatch',
    descKey: 'flow.templates.priceWatch.desc',
    primarySkill: 'price_search',
    hue: 'orange',
    setupCount: 4,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.priceWatch'),
      description: t('flow.templates.priceWatch.desc'),
      enabled: false,
      trigger: intervalCron(6, 'hours'),
      variables: [
        textVar('priceQuery', t),
        textVar('priceExclude', t, false),
        textVar('priceMin', t, false),
        { ...chatVar(t), hint: t('flow.templates.priceWatch.var.chatId.hint') },
      ],
      steps: [
        step('price_search', {
          ...DEFAULT_SKILL_CONFIG.price_search,
          query: '{{var.priceQuery}}',
          exclude: '{{var.priceExclude}}',
          minPrice: '{{var.priceMin}}',
          track: 'true',
        }, t('flow.templates.priceWatch.step.search'), 'price_1'),
        step('stop', { value: '{{price_1.news}}' }, t('flow.templates.priceWatch.step.stopSame')),
        step('text', { text: t('flow.templates.priceWatch.message') }, t('flow.templates.priceWatch.step.message'), 'msg'),
        step('if', { left: '{{var.chatId}}', operator: 'is_empty', right: '' }, t('flow.templates.priceWatch.step.ifDesktop')),
        step('notify', {
          title: `${t('flow.templates.priceWatch.notify.title')} · {{var.priceQuery}}`,
          body: '{{msg}}',
        }, t('flow.templates.priceWatch.step.notify')),
        step('stop', { value: '{{var.chatId}}' }, t('flow.templates.priceWatch.step.stopDesktop')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('bot', { chatId: '{{var.chatId}}', message: '{{msg}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'netflix_watch',
    category: 'follow',
    titleKey: 'flow.templates.netflixWatch',
    descKey: 'flow.templates.netflixWatch.desc',
    primarySkill: 'mcp',
    hue: 'red',
    setupCount: 2,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.netflixWatch'),
      description: t('flow.templates.netflixWatch.desc'),
      enabled: false,
      trigger: intervalCron(6, 'hours'),
      variables: [
        { ...textVar('netflixUrl', t), placeholder: 'https://www.netflix.com/title/81712068' },
        { ...chatVar(t), hint: t('flow.templates.netflixWatch.var.chatId.hint') },
      ],
      steps: [
        step('mcp', {
          ...DEFAULT_SKILL_CONFIG.mcp,
          server: siteConnectorServerId('netflix'),
          tool: 'netflix_series',
          arguments: JSON.stringify({ url: '{{var.netflixUrl}}' }),
          access: 'read',
        }, t('flow.templates.netflixWatch.step.read'), 'series_1'),
        step('js', { code: NETFLIX_LATEST_CODE }, t('flow.templates.netflixWatch.step.latest'), 'latest_1'),
        step('stop', { value: '{{latest_1}}' }, t('flow.templates.netflixWatch.step.stopNone')),
        step('on_change', { value: '{{latest_1}}' }, t('flow.templates.netflixWatch.step.compare'), 'changed_1'),
        step('stop', { value: '{{changed_1}}' }, t('flow.templates.netflixWatch.step.stopSame')),
        step('js', { code: NETFLIX_EPISODE_CODE }, t('flow.templates.netflixWatch.step.message'), 'episode_1'),
        step('if', { left: '{{var.chatId}}', operator: 'is_empty', right: '' }, t('flow.templates.netflixWatch.step.ifDesktop')),
        step('notify', { title: t('flow.templates.netflixWatch.notify.title'), body: '{{episode_1}}' }, t('flow.templates.netflixWatch.step.notify')),
        step('stop', { value: '{{var.chatId}}' }, t('flow.templates.netflixWatch.step.stopDesktop')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('bot', {
          chatId: '{{var.chatId}}', message: `${t('flow.templates.netflixWatch.notify.title')}\n{{episode_1}}`, attachment: '', attachmentType: 'auto', emitFailFlag: 'false',
        }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'testflight_watch',
    category: 'follow',
    titleKey: 'flow.templates.testflightWatch',
    descKey: 'flow.templates.testflightWatch.desc',
    primarySkill: 'on_change',
    hue: 'pink',
    setupCount: 2,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.testflightWatch'),
      description: t('flow.templates.testflightWatch.desc'),
      enabled: false,
      trigger: intervalCron(15),
      variables: [textVar('tfUrl', t, true, true), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('js', { code: TESTFLIGHT_STATUS_CODE }, t('flow.templates.testflightWatch.step.read'), 'tf_1'),
        step('stop', { value: '{{tf_1}}' }, t('flow.templates.testflightWatch.step.stopUnread')),
        step('on_change', { value: '{{tf_1}}' }, t('flow.templates.testflightWatch.step.compare'), 'changed_1'),
        step('stop', { value: '{{changed_1}}' }, t('flow.templates.testflightWatch.step.stopSame')),
        step('if', { left: '{{tf_1}}', operator: 'not_equals', right: 'none' }, t('flow.templates.testflightWatch.step.ifOpen')),
        step('bot', { chatId: '{{var.chatId}}', message: t('flow.templates.testflightWatch.message.open'), attachment: '', attachmentType: 'auto', emitFailFlag: 'false' }, t('flow.templates.step.bot'), 'bot_1'),
        step('end_if', {}, t('flow.skill.end_if')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'web_monitor',
    category: 'follow',
    titleKey: 'flow.templates.webMonitor',
    descKey: 'flow.templates.webMonitor.desc',
    primarySkill: 'scraper',
    hue: 'blue',
    setupCount: 3,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.webMonitor'),
      description: t('flow.templates.webMonitor.desc'),
      enabled: false,
      trigger: weekdayCron(9),
      variables: [
        textVar('siteUrl', t),
        listSelectorVar('siteUrl', t),
        derivedSelectorVar('titleSelector', t),
        derivedSelectorVar('linkSelector', t),
        chatVar(t),
      ],
      steps: [
        recipientGuard(t),
        step('scraper', {
          url: '{{var.siteUrl}}',
          itemSelector: '{{var.itemSelector}}',
          titleSelector: '{{var.titleSelector}}',
          linkSelector: '{{var.linkSelector}}',
          maxItems: '5',
        }, t('flow.templates.webMonitor.step.scraper'), 'scraper_1'),
        step('stop', { value: '{{scraper_1}}' }, t('flow.templates.step.stop_noNew')),
        step('loop', { input: '{{scraper_1}}', loopVar: 'item', limitIterations: 'true', maxIterations: '5' }, t('flow.templates.webMonitor.step.loop'), 'loop_1'),
        step('browser', { url: '{{item.link}}', includeImage: 'true', emitFailFlag: 'true' }, t('flow.templates.webMonitor.step.browser'), 'browser_1'),
        ...skipEmpty('flow.templates.webMonitor.step.skipEmpty', t, '{{browser_1}}', 'is_empty'),
        step('llm', llmConfig(articleBriefingPrompt(locale), { emitFailFlag: 'true' }), t('flow.templates.webMonitor.step.llm'), 'llm_1'),
        ...skipEmpty('flow.templates.webMonitor.step.skipFailed', t, '{{llm_1.isFailed}}', 'equals', '1'),
        step('bot', { chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '{{browser_1.image}}', attachmentType: 'auto', emitFailFlag: 'true' }, t('flow.templates.step.bot'), 'bot_1'),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'cmd_ask',
    category: 'command',
    titleKey: 'flow.templates.cmdAsk',
    descKey: 'flow.templates.cmdAsk.desc',
    primarySkill: 'llm',
    hue: 'violet',
    command: 'ask',
    setupCount: 0,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('ask', 'flow.templates.cmdAsk.desc', t);
      return {
        id: makeId(),
        name: t('flow.templates.cmdAsk'),
        description: t('flow.templates.cmdAsk.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('llm', llmConfig(askPrompt(locale)), t('flow.templates.step.answer'), 'llm_1'),
          replyStep(t),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'cmd_council',
    category: 'command',
    titleKey: 'flow.templates.cmdCouncil',
    descKey: 'flow.templates.cmdCouncil.desc',
    primarySkill: 'llm',
    hue: 'violet',
    icon: Scale,
    command: 'council',
    setupCount: 0,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('council', 'flow.templates.cmdCouncil.desc', t);
      const memberPrompt = councilMemberPrompt(locale);
      const members = COUNCIL_MEMBERS.map(({ key, provider }) => step(
        'llm',
        llmConfig(memberPrompt, { provider: PROVIDER_URLS[provider], emitFailFlag: 'true' }),
        t(`flow.templates.cmdCouncil.step.${key}`),
        key,
      ));
      return {
        id: makeId(),
        name: t('flow.templates.cmdCouncil'),
        description: t('flow.templates.cmdCouncil.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('stop', { value: '{{input}}' }, t('flow.templates.cmdCouncil.step.needQuestion')),
          ...members,
          step('llm', llmConfig(councilSynthesisPrompt(locale)), t('flow.templates.cmdCouncil.step.compare'), 'llm_1'),
          replyStep(t),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'cmd_summarize',
    category: 'command',
    titleKey: 'flow.templates.cmdSum',
    descKey: 'flow.templates.cmdSum.desc',
    primarySkill: 'browser',
    hue: 'blue',
    command: 'sum',
    setupCount: 0,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('sum', 'flow.templates.cmdSum.desc', t);
      return {
        id: makeId(),
        name: t('flow.templates.cmdSum'),
        description: t('flow.templates.cmdSum.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('browser', { url: '{{input}}', includeImage: 'false', emitFailFlag: 'false' }, t('flow.templates.step.fetchPage'), 'browser_1'),
          step('llm', llmConfig(summarizeUrlPrompt(locale)), t('flow.templates.step.summarize'), 'llm_1'),
          replyStep(t),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'cmd_lyrics',
    category: 'command',
    titleKey: 'flow.templates.cmdLyrics',
    descKey: 'flow.templates.cmdLyrics.desc',
    primarySkill: 'mcp',
    hue: 'violet',
    command: 'lyrics',
    setupCount: 0,
    build: (t): FlowDefinition => ({
      id: makeId(), name: t('flow.templates.cmdLyrics'), description: t('flow.templates.cmdLyrics.desc'), enabled: false,
      trigger: commandTriggers('lyrics', 'flow.templates.cmdLyrics.desc', t, 'all').trigger,
      steps: [step('mcp', {
        server: BUILTIN_LYRICS_SERVER_ID, tool: 'lyrics_find', arguments: JSON.stringify({ query: '{{input}}' }), access: 'read',
      }, t('settings.mcp.lyrics.title'), 'song')],
      ...timestamps(),
    }),
  },
  {
    key: 'cmd_youtube',
    category: 'command',
    titleKey: 'flow.templates.cmdYt',
    descKey: 'flow.templates.cmdYt.desc',
    primarySkill: 'youtube',
    hue: 'red',
    command: 'yt',
    setupCount: 0,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('yt', 'flow.templates.cmdYt.desc', t);
      return {
        id: makeId(),
        name: t('flow.templates.cmdYt'),
        description: t('flow.templates.cmdYt.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('youtube', { url: '{{input}}' }, t('flow.templates.ytSubs.step.transcript'), 'yt_1'),
          step('llm', llmConfig(ytCommandPrompt(locale)), t('flow.templates.step.summarize'), 'llm_1'),
          replyStep(t),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'cmd_stock',
    category: 'command',
    titleKey: 'flow.templates.cmdStock',
    descKey: 'flow.templates.cmdStock.desc',
    primarySkill: 'stock',
    hue: 'teal',
    command: 'stock',
    setupCount: 0,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('stock', 'flow.templates.cmdStock.desc', t);
      return {
        id: makeId(),
        name: t('flow.templates.cmdStock'),
        description: t('flow.templates.cmdStock.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('stock', { symbol: '{{input}}' }, t('flow.templates.step.stock'), 'stock_1'),
          step('llm', llmConfig(stockQuotePrompt(locale)), t('flow.templates.step.explain'), 'llm_1'),
          replyStep(t),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'cmd_currency',
    category: 'command',
    titleKey: 'flow.templates.cmdCurrency',
    descKey: 'flow.templates.cmdCurrency.desc',
    primarySkill: 'forex',
    hue: 'cyan',
    command: 'cur',
    setupCount: 1,
    build: (t, locale): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('cur', 'flow.templates.cmdCurrency.desc', t);
      const reply = (message: string, outputKey: string): SkillInstance => step('bot', {
        chatId: '{{bot.triggerChatId}}',
        message,
        attachment: '',
        attachmentType: 'auto',
        emitFailFlag: 'true',
      }, t('flow.templates.step.reply'), outputKey);
      return {
        id: makeId(),
        name: t('flow.templates.cmdCurrency'),
        description: t('flow.templates.cmdCurrency.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        variables: [{ ...selectVar('homeCurrency', t, currencyOptions(t), homeCurrencyFor(locale)), required: false }],
        steps: [
          step('js', { code: currencyPartCode('amount') }, t('flow.templates.cmdCurrency.step.amount'), 'cur_amount'),
          step('js', { code: currencyPartCode('base') }, t('flow.templates.cmdCurrency.step.base'), 'cur_base'),
          step('js', { code: currencyPartCode('target') }, t('flow.templates.cmdCurrency.step.target'), 'cur_target'),
          step('if', { left: '{{cur_base}}', operator: 'is_empty', right: '' }, t('flow.templates.cmdCurrency.step.ifUnreadable')),
          reply(t('flow.templates.cmdCurrency.usage'), 'bot_usage'),
          step('end_if', {}, t('flow.skill.end_if')),
          step('stop', { value: '{{cur_base}}' }, t('flow.templates.cmdCurrency.step.stopUnreadable')),
          step('forex', {
            base: '{{cur_base}}',
            target: '{{cur_target}}',
            amount: '{{cur_amount}}',
            precision: '4',
            period: '',
            date: '',
          }, t('flow.templates.step.forex'), 'fx_1'),
          step('if', { left: '{{fx_1.isFailed}}', operator: 'equals', right: '1' }, t('flow.templates.cmdCurrency.step.ifUnknown')),
          reply(t('flow.templates.cmdCurrency.unknown'), 'bot_unknown'),
          step('end_if', {}, t('flow.skill.end_if')),
          step('if', { left: '{{fx_1.isFailed}}', operator: 'not_equals', right: '1' }, t('flow.templates.cmdCurrency.step.ifKnown')),
          reply(t('flow.templates.cmdCurrency.message'), 'bot_1'),
          step('end_if', {}, t('flow.skill.end_if')),
        ],
        ...timestamps(),
      };
    },
  },
  {
    key: 'cmd_markdown_doc',
    category: 'command',
    titleKey: 'flow.templates.cmdMd',
    descKey: 'flow.templates.cmdMd.desc',
    primarySkill: 'share',
    hue: 'indigo',
    icon: FileOutput,
    command: 'md',
    setupCount: 0,
    build: (t): FlowDefinition => {
      const { trigger, extraTriggers } = commandTriggers('md', 'flow.templates.cmdMd.desc', t);
      return {
        id: makeId(),
        name: t('flow.templates.cmdMd'),
        description: t('flow.templates.cmdMd.desc'),
        enabled: false,
        trigger,
        extraTriggers,
        steps: [
          step('js', { code: MD_FORMAT_CODE }, t('flow.templates.md.step.format'), 'fmt'),
          step('js', { code: MD_BODY_CODE }, t('flow.templates.md.step.body'), 'body'),
          step('share', {
            content: '{{body}}',
            format: '{{fmt}}',
            zip: 'false',
            title: '',
            filename: '',
            palette: 'linen',
            backgroundStyle: 'gradient',
            width: '1200',
            expire: '1week',
            burnAfterReading: 'false',
            emitFailFlag: 'false',
          }, t('flow.templates.md.step.render'), 'doc'),
          step('text', { text: '{{doc.summary}}\n{{doc}}' }, t('flow.templates.md.step.reply'), 'reply'),
          step('bot', {
            chatId: '{{bot.triggerChatId}}',
            message: '{{reply}}',
            attachment: '{{file}}',
            attachmentType: 'auto',
            emitFailFlag: 'true',
          }, t('flow.templates.step.reply'), 'bot_1'),
        ],
        ...timestamps(),
      };
    },
  },
];
