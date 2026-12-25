import { BUILTIN_TWSTOCK_SERVER_ID } from '../../../../shared/builtinConnectors';
import { DEFAULT_SKILL_CONFIG } from '../../../../shared/flowSkillSchema';
import type { FlowDefinition, FlowVariable } from '../../../../shared/types';
import {
  chatVar, deliverSteps, desktopChatVar, eachOf, intervalCron, llmConfig, makeId, monthlyCron, numberVar, openAnswer, recipientGuard,
  selectVar, singleWeekdayCron, step, textVar, timestamps,
} from './templateParts';
import type { Translate } from './templateParts';
import { twRevenuePrompt } from './templatePrompts';
import type { FlowTemplate } from './templateTypes';

function twStocksVar(t: Translate): FlowVariable {
  return { ...textVar('twStocks', t), maxItems: '10' };
}

export const MONEY_TEMPLATES: FlowTemplate[] = [
  {
    key: 'stock_price',
    category: 'money',
    titleKey: 'flow.templates.stockPrice',
    descKey: 'flow.templates.stockPrice.desc',
    primarySkill: 'stock',
    hue: 'teal',
    setupCount: 4,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.stockPrice'),
      description: t('flow.templates.stockPrice.desc'),
      enabled: false,
      trigger: intervalCron(15),
      variables: [
        { ...textVar('stockSymbol', t), maxItems: '1' },
        selectVar('stockDirection', t, [
          { value: 'below', label: t('flow.templates.var.stockDirection.below') },
          { value: 'above', label: t('flow.templates.var.stockDirection.above') },
        ], 'below'),
        { ...numberVar('stockTarget', t, '') },
        desktopChatVar(t),
      ],
      steps: [
        step('stock', { symbol: '{{var.stockSymbol}}' }, t('flow.templates.step.stock'), 'stock_1'),
        step('stop', { value: '{{stock_1.price}}' }, t('flow.templates.stockPrice.step.stopUnread')),
        step('if', { left: '{{var.stockDirection}}', operator: 'equals', right: 'below' }, t('flow.templates.stockPrice.step.ifBelow')),
        step('if', { left: '{{stock_1.price}}', operator: 'at_most', right: '{{var.stockTarget}}' }, t('flow.templates.stockPrice.step.ifFell')),
        step('text', { text: 'reached {{var.stockSymbol}} below {{var.stockTarget}}' }, t('flow.templates.stockPrice.step.reached'), 'fell'),
        step('end_if', {}, t('flow.skill.end_if')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('if', { left: '{{var.stockDirection}}', operator: 'equals', right: 'above' }, t('flow.templates.stockPrice.step.ifAbove')),
        step('if', { left: '{{stock_1.price}}', operator: 'at_least', right: '{{var.stockTarget}}' }, t('flow.templates.stockPrice.step.ifRose')),
        step('text', { text: 'reached {{var.stockSymbol}} above {{var.stockTarget}}' }, t('flow.templates.stockPrice.step.reached'), 'rose'),
        step('end_if', {}, t('flow.skill.end_if')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('on_change', { value: '{{fell}}{{rose}}' }, t('flow.templates.step.onlyOnce'), 'changed_1'),
        step('stop', { value: '{{changed_1}}' }, t('flow.templates.step.stopUnderThreshold')),
        ...deliverSteps(t, t('flow.templates.stockPrice.notify.title'), t('flow.templates.stockPrice.message')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'tw_revenue',
    category: 'money',
    titleKey: 'flow.templates.twRevenue',
    descKey: 'flow.templates.twRevenue.desc',
    primarySkill: 'stock',
    hue: 'teal',
    setupCount: 2,
    build: (t, locale): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.twRevenue'),
      description: t('flow.templates.twRevenue.desc'),
      enabled: false,
      trigger: monthlyCron([11], 9),
      variables: [twStocksVar(t), chatVar(t)],
      steps: [
        recipientGuard(t),
        step('mcp', {
          ...DEFAULT_SKILL_CONFIG.mcp, server: BUILTIN_TWSTOCK_SERVER_ID, tool: 'tw_stock_revenue', arguments: JSON.stringify({ stocks: '{{var.twStocks}}' }), access: 'read',
        }, t('flow.templates.twRevenue.step.read'), 'revenue_1'),
        step('llm', llmConfig(twRevenuePrompt(locale)), t('flow.templates.step.brief'), 'llm_1'),
        step('bot', {
          chatId: '{{var.chatId}}', message: '{{llm_1}}', attachment: '', attachmentType: 'auto', emitFailFlag: 'false',
        }, t('flow.templates.step.bot'), 'bot_1'),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'ex_dividend',
    category: 'money',
    titleKey: 'flow.templates.exDividend',
    descKey: 'flow.templates.exDividend.desc',
    primarySkill: 'stock',
    hue: 'teal',
    setupCount: 2,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.exDividend'),
      description: t('flow.templates.exDividend.desc'),
      enabled: false,
      trigger: singleWeekdayCron(5, 8, 30),
      variables: [twStocksVar(t), desktopChatVar(t)],
      steps: [
        step('mcp', {
          ...DEFAULT_SKILL_CONFIG.mcp, server: BUILTIN_TWSTOCK_SERVER_ID, tool: 'tw_stock_dividends', arguments: JSON.stringify({ stocks: '{{var.twStocks}}', days: 7 }), access: 'read',
        }, t('flow.templates.exDividend.step.read'), 'dividends_1'),
        openAnswer(t, 'dividends_1', 'answer'),
        eachOf('[{{answer.companies}},{{answer.funds}}]', 'group', t('flow.templates.exDividend.step.eachGroup')),
        eachOf('{{group.rows}}', 'row', t('flow.templates.exDividend.step.eachStock')),
        step('if', { left: '{{row.ex_day}}', operator: 'equals', right: '{{answer.from}}' }, t('flow.templates.exDividend.step.ifToday')),
        step('stop', { value: '' }, t('flow.templates.exDividend.step.skipToday')),
        step('end_if', {}, t('flow.skill.end_if')),
        step('if', { left: '{{row.cash_ntd_per_share}}', operator: 'greater_than', right: '0' }, t('flow.templates.exDividend.step.ifCash')),
        step('text', { text: t('flow.templates.exDividend.cash') }, t('flow.templates.exDividend.step.cash'), 'cash'),
        step('end_if', {}, t('flow.skill.end_if')),
        ...deliverSteps(t, t('flow.templates.exDividend.notify.title'), t('flow.templates.exDividend.message'), { perItem: true }),
        step('end_loop', {}, t('flow.skill.end_loop')),
        step('end_loop', {}, t('flow.skill.end_loop')),
        step('if', { left: '{{answer.unresolved}}{{answer.unread}}', operator: 'contains', right: '[' }, t('flow.templates.exDividend.step.ifIncomplete')),
        ...deliverSteps(t, t('flow.templates.exDividend.notify.title'), t('flow.templates.exDividend.incomplete'), { perItem: true, outputKey: 'bot_incomplete' }),
        step('end_if', {}, t('flow.skill.end_if')),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
];
