import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { TriangleExclamationPoint } from 'lucide-react';
import { AppModal } from '../../components/AppModal';
import { CalendarPicker } from '../../components/CalendarPicker';
import { LineAccountSelect, type LineAccountState } from '../../components/LineAccountSelect';
import { VariableField } from './VariableField';
import { analyzeFlow } from './flowCapabilities';
import { SKILL_ICON } from './skills';
import { TemplateIcon } from './TemplateIcon';
import { YtdlToolsSetup } from '../../components/ytdl/YtdlToolsSetup';
import { GroupHeader } from '../../components/GroupHeader';
import { useI18nStore } from '../../store/i18nStore';
import { listNames } from '../../utils/listNames';
import { useAppStore } from '../../store/appStore';
import { flowApi, telegramApi, lineApi, socketBotApi } from '../../api/electronApi';
import { SOCKET_BOT_PLATFORMS } from '../../../../shared/types';
import { isUsableWatchFolder } from '../../../../shared/flowFileTrigger';
import { fillTemplate } from '../../../../shared/fillTemplate';
import {
  CALENDAR_QUESTION_KEY, MESSAGE_CHATS_QUESTION_KEY, WIZARD_SETUP_NEEDS, lineReadAccount, pushBotMissing, readsLineChats, recipientLeftForLater, setupCheckSkills, setupMissing, setupNeedsCategory, setupQuestions,
  watchFolderQuestion, withCalendar, withLineReadAccount, withMessageAccount, withMessageChats, withWatchFolder,
} from './setupQuestions';
import { MessageChatsField, messageSourcePlatform } from './MessageTriggerFields';
import { messageTriggerAccount, messageTriggerChats } from '../../../../shared/flowMessageTrigger';
import type { FlowTemplate } from './examples';
import type { BotPlatform, FlowDefinition, FlowSetupNeed, SkillType } from '../../../../shared/types';
import { Z_MODAL_NESTED } from '../../config/zLayers';

export interface FlowSetupWizardProps {
  template: FlowTemplate | null;
  t: (key: string) => string;
  onClose: () => void;
  onCreate: (flow: FlowDefinition) => void;
}

export const FlowSetupWizard: React.FC<FlowSetupWizardProps> = ({ template, t, onClose, onCreate }) => {
  const locale = useI18nStore((s) => s.locale);
  const openSettingsCategory = useAppStore((s) => s.openSettingsCategory);
  const [flow, setFlow] = useState<FlowDefinition | null>(null);
  const [readyBots, setReadyBots] = useState<ReadonlySet<BotPlatform> | null>(null);
  const [connectionNeeds, setConnectionNeeds] = useState<FlowSetupNeed[]>([]);
  const [lineAccount, setLineAccount] = useState<LineAccountState>('checking');

  useEffect(() => {
    setFlow(template ? template.build(t, locale) : null);
  }, [template, t, locale]);

  const needsBot = useMemo(() => (flow ? analyzeFlow(flow).setup.includes('bot') : false), [flow]);
  const needsYtdlTools = useMemo(() => (flow ? flow.steps.some((s) => s.type === 'youtube_download') : false), [flow]);
  const stepTypes = useMemo(() => (flow ? setupCheckSkills(flow).join(' ') : ''), [flow]);

  useEffect(() => {
    setReadyBots(null);
    if (!needsBot) return undefined;
    let alive = true;
    void Promise.all([
      telegramApi.getSettings(),
      lineApi.getSettings(),
      ...SOCKET_BOT_PLATFORMS.map((platform) => socketBotApi.getSettings(platform)),
    ]).then(([tg, ln, ...socket]) => {
      if (!alive) return;
      setReadyBots(new Set<BotPlatform>([
        ...(tg.hasToken ? ['telegram' as const] : []),
        ...(ln.hasChannelAccessToken ? ['line' as const] : []),
        ...SOCKET_BOT_PLATFORMS.filter((_platform, at) => {
          const settings = socket[at];
          return settings !== null && settings !== undefined && Object.values(settings.secrets).every((secret) => secret?.has);
        }),
      ]));
    });
    return () => { alive = false; };
  }, [needsBot]);

  useEffect(() => {
    setConnectionNeeds([]);
    if (!stepTypes) return undefined;
    let alive = true;
    void flowApi.setupBlockers(stepTypes.split(' ') as SkillType[]).then((blocked) => {
      if (!alive) return;
      const needs = new Set(blocked.map((b) => b.need));
      setConnectionNeeds(WIZARD_SETUP_NEEDS.filter((need) => needs.has(need)));
    });
    return () => { alive = false; };
  }, [stepTypes]);

  if (!template || !flow) return null;

  const variables = flow.variables ?? [];
  const questions = setupQuestions(flow, t);
  const folderQuestion = watchFolderQuestion(flow, t);
  const missing = setupMissing(flow, t);
  const lineAccountState = readsLineChats(flow) ? lineAccount : 'ok';
  const missingNames = [...(lineAccountState === 'unusable' ? [t('flow.skill.line_read.account')] : []), ...missing.map((v) => v.label || v.key)].join(t('common.listSeparator'));
  const isCommand = template.category === 'command';
  const pushBot = readyBots && !isCommand ? pushBotMissing(flow, readyBots) : null;
  const botNotice = pushBot
    ? fillTemplate(t('flow.setup.needsBot.pushOn'), { bot: t(`flow.skill.bot.platform.${pushBot}`) })
    : isCommand && readyBots?.size === 0 ? t('flow.setup.needsBot.command') : '';

  const setVarValue = (key: string, value: string): void => {
    if (folderQuestion && key === folderQuestion.key) {
      setFlow((f) => (f ? withWatchFolder(f, value) : f));
      return;
    }
    setVarValues({ [key]: value });
  };

  const setVarValues = (patch: Record<string, string>): void => {
    setFlow((f) => (f ? {
      ...f,
      variables: (f.variables ?? []).map((v) => (v.key in patch ? { ...v, value: patch[v.key] } : v)),
    } : f));
  };

  const goToSettings = (): void => { openSettingsCategory('bots'); onClose(); };
  const goToConnectors = (): void => { openSettingsCategory(setupNeedsCategory(connectionNeeds)); onClose(); };

  const folderError = (value: string): string | undefined =>
    value.trim() && !isUsableWatchFolder(value) ? t('flow.trigger.file.folderInvalid') : undefined;

  const connectionList = listNames(connectionNeeds.map((need) => t(`flow.build.need.${need}`)), locale);

  return (
    <AppModal
      opened
      onClose={onClose}
      title={t(template.titleKey)}
      icon={template.icon ? <template.icon size={16} /> : SKILL_ICON[template.primarySkill]}
      size="md"
      zIndex={Z_MODAL_NESTED}
    >
      <Stack gap="md">
        <Group gap="sm" align="flex-start" wrap="nowrap">
          <TemplateIcon template={template} size={40} />
          <Text fz="sm" c="var(--text-muted)" style={{ lineHeight: 1.6 }}>{t(template.descKey)}</Text>
        </Group>

        {botNotice && (
          <Alert color="var(--mantine-color-warning)" icon={<TriangleExclamationPoint size={14} />} p="xs">
            <Stack gap={6}>
              <Text fz="xs" style={{ lineHeight: 1.6 }}>{botNotice}</Text>
              <Button variant="light" color="var(--mantine-color-warning)" size="xs" onClick={goToSettings} style={{ alignSelf: 'flex-start' }}>
                {t('flow.setup.openSettings')}
              </Button>
            </Stack>
          </Alert>
        )}

        {connectionNeeds.length > 0 && (
          <Alert color="var(--mantine-color-warning)" icon={<TriangleExclamationPoint size={14} />} p="xs">
            <Stack gap={6}>
              <Text fz="xs" style={{ lineHeight: 1.6 }}>
                {fillTemplate(t('flow.setup.needsConnection'), { needs: connectionList })}
              </Text>
              <Button variant="light" color="var(--mantine-color-warning)" size="xs" onClick={goToConnectors} style={{ alignSelf: 'flex-start' }}>
                {t('flow.setup.openSettings')}
              </Button>
            </Stack>
          </Alert>
        )}

        {needsYtdlTools && (
          <Stack gap={6}>
            <GroupHeader label={t('ytdl.tools.title')} variant="plain" />
            <YtdlToolsSetup />
          </Stack>
        )}

        {}
        {readsLineChats(flow) && (
          <LineAccountSelect
            value={lineReadAccount(flow)}
            onChange={(account) => setFlow((f) => (f ? withLineReadAccount(f, account) : f))}
            label={t('flow.skill.line_read.account')}
            onState={setLineAccount}
          />
        )}

        {questions.length === 0 ? (
          <Text fz="sm" c="var(--text-muted)">{t('flow.setup.nothingToSetUp')}</Text>
        ) : (
          <Stack gap="sm">
            {questions.map((variable) => (variable.key === MESSAGE_CHATS_QUESTION_KEY ? (
              <MessageChatsField
                key={variable.key}
                platform={messageSourcePlatform(flow.trigger)}
                account={messageTriggerAccount(flow.trigger)}
                chats={messageTriggerChats(flow.trigger)}
                onChange={(chats) => setFlow((f) => (f ? withMessageChats(f, chats) : f))}
                onAccountChange={(account) => setFlow((f) => (f ? withMessageAccount(f, account) : f))}
                t={t}
                label={variable.question || variable.label}
                variables={variables}
              />
            ) : variable.key === CALENDAR_QUESTION_KEY ? (
              <CalendarPicker
                key={variable.key}
                one
                value={variable.value}
                onChange={(calendar) => setFlow((f) => (f ? withCalendar(f, calendar) : f))}
                t={t}
                label={variable.question || variable.label}
                hint={variable.hint ?? ''}
                onBeforeNavigate={onClose}
              />
            ) : (
              <VariableField
                key={variable.key}
                variable={variable}
                allVariables={variables}
                steps={flow.steps}
                asQuestion
                error={variable.key === folderQuestion?.key ? folderError(variable.value) : undefined}
                onChange={(value) => setVarValue(variable.key, value)}
                onChangeMany={setVarValues}
                onBeforeNavigate={onClose}
                t={t}
              />
            )))}
          </Stack>
        )}

        {missingNames && (
          <Group gap={6} align="center" wrap="nowrap">
            <TriangleExclamationPoint size={13} color="var(--warning-text)" style={{ flexShrink: 0 }} />
            <Text fz="xs" c="var(--text-muted)">{t('flow.setup.missingPrefix')}{missingNames}</Text>
          </Group>
        )}

        {!missingNames && recipientLeftForLater(flow) && (
          <Text fz="xs" c="var(--text-muted)">{t('flow.setup.addedOff')}</Text>
        )}

        <Group justify="flex-end">
          {}
          <Button variant="default" size="xs" onClick={onClose}>{t('flow.setup.back')}</Button>
          <Button variant="filled" size="xs" disabled={missingNames !== '' || lineAccountState !== 'ok'} onClick={() => onCreate(flow)}>
            {t('flow.setup.add')}
          </Button>
        </Group>
      </Stack>
    </AppModal>
  );
};
