import { CloudLightning, TrainFront } from 'lucide-react';
import { BUILTIN_RAIL_SERVER_ID, BUILTIN_TWLIFE_SERVER_ID } from '../../../../shared/builtinConnectors';
import { DEFAULT_SKILL_CONFIG } from '../../../../shared/flowSkillSchema';
import { TAIWAN_COUNTIES } from '../../../../shared/taiwanCounties';
import type { FlowDefinition } from '../../../../shared/types';
import {
  dailyCron, deliverSteps, desktopChatVar, eachOf, makeId, openAnswer, selectVar, step, timestamps, weekdayCron,
} from './templateParts';
import type { FlowTemplate } from './templateTypes';

const METRO_SYSTEMS = ['taipei', 'new_taipei', 'airport', 'taichung', 'kaohsiung'] as const;

export const TAIWAN_TEMPLATES: FlowTemplate[] = [
  {
    key: 'closure_alert',
    category: 'alert',
    titleKey: 'flow.templates.closureAlert',
    descKey: 'flow.templates.closureAlert.desc',
    primarySkill: 'mcp',
    hue: 'orange',
    icon: CloudLightning,
    setupCount: 2,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.closureAlert'),
      description: t('flow.templates.closureAlert.desc'),
      enabled: false,
      trigger: dailyCron(22),
      extraTriggers: [dailyCron(6)],
      variables: [selectVar('twCounty', t, TAIWAN_COUNTIES.map((name) => ({ value: name, label: name })), ''), desktopChatVar(t)],
      steps: [
        step('mcp', {
          ...DEFAULT_SKILL_CONFIG.mcp, server: BUILTIN_TWLIFE_SERVER_ID, tool: 'tw_closures', arguments: JSON.stringify({ place: '{{var.twCounty}}' }), access: 'read', emitFailFlag: 'true',
        }, t('flow.templates.closureAlert.step.read'), 'closures_1'),
        step('if', { left: '{{closures_1}}', operator: 'is_empty', right: '' }, t('flow.templates.closureAlert.step.ifUnread')),
        ...deliverSteps(t, t('flow.templates.closureAlert.notify.title'), t('flow.templates.closureAlert.unread'), { outputKey: 'bot_failed' }),
        step('stop', { value: '{{closures_1}}' }, t('flow.templates.closureAlert.step.stopUnread')),
        step('end_if', {}, t('flow.skill.end_if')),
        openAnswer(t, 'closures_1', 'answer'),
        step('if', { left: '{{answer.status}}', operator: 'equals', right: 'unknown' }, t('flow.templates.closureAlert.step.ifUnread')),
        ...deliverSteps(t, t('flow.templates.closureAlert.notify.title'), t('flow.templates.closureAlert.unread'), { outputKey: 'bot_unread' }),
        step('end_if', {}, t('flow.skill.end_if')),
        eachOf('{{answer.rows}}', 'row', t('flow.templates.closureAlert.step.each')),
        ...deliverSteps(t, t('flow.templates.closureAlert.notify.title'), t('flow.templates.closureAlert.message'), { perItem: true }),
        step('end_loop', {}, t('flow.skill.end_loop')),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
  {
    key: 'metro_alert',
    category: 'alert',
    titleKey: 'flow.templates.metroAlert',
    descKey: 'flow.templates.metroAlert.desc',
    primarySkill: 'mcp',
    hue: 'indigo',
    icon: TrainFront,
    setupCount: 2,
    build: (t): FlowDefinition => ({
      id: makeId(),
      name: t('flow.templates.metroAlert'),
      description: t('flow.templates.metroAlert.desc'),
      enabled: false,
      trigger: weekdayCron(7, 30),
      extraTriggers: [weekdayCron(17, 30)],
      variables: [
        selectVar('metroSystem', t, METRO_SYSTEMS.map((value) => ({ value, label: t(`flow.templates.var.metroSystem.${value}`) })), ''),
        desktopChatVar(t),
      ],
      steps: [
        step('mcp', {
          ...DEFAULT_SKILL_CONFIG.mcp, server: BUILTIN_RAIL_SERVER_ID, tool: 'metro_status', arguments: JSON.stringify({ system: '{{var.metroSystem}}' }), access: 'read',
        }, t('flow.templates.metroAlert.step.read'), 'metro_1'),
        openAnswer(t, 'metro_1', 'answer'),
        eachOf('{{answer.lines}}', 'line', t('flow.templates.metroAlert.step.each')),
        step('if', { left: '{{line.normal}}', operator: 'equals', right: 'false' }, t('flow.templates.metroAlert.step.ifNotNormal')),
        ...deliverSteps(t, t('flow.templates.metroAlert.notify.title'), t('flow.templates.metroAlert.message'), { perItem: true }),
        step('end_if', {}, t('flow.skill.end_if')),
        step('end_loop', {}, t('flow.skill.end_loop')),
        step('end_loop', {}, t('flow.skill.end_loop')),
      ],
      ...timestamps(),
    }),
  },
];
