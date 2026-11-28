import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { TriangleExclamationPoint } from 'lucide-react';
import { AppModal } from '../../components/AppModal';
import { VariableField } from './VariableField';
import { analyzeFlow } from './flowCapabilities';
import { SKILL_ICON } from './skills';
import { TemplateIcon } from './TemplateIcon';
import { YtdlToolsSetup } from '../../components/ytdl/YtdlToolsSetup';
import { GroupHeader } from '../../components/GroupHeader';
import { useI18nStore } from '../../store/i18nStore';
import { useAppStore } from '../../store/appStore';
import { flowApi, telegramApi, lineApi, socketBotApi } from '../../api/electronApi';
import { SOCKET_BOT_PLATFORMS } from '../../../../shared/types';
import { isUsableWatchFolder } from '../../../../shared/flowFileTrigger';
import { fillTemplate } from '../../../../shared/fillTemplate';
import {
  MESSAGE_CHATS_QUESTION_KEY, WIZARD_SETUP_NEEDS, setupCheckSkills, setupMissing, setupNeedsCategory, setupQuestions,
  watchFolderQuestion, withMessageChats, withWatchFolder,
} from './setupQuestions';
import { MessageChatsField, messageSourcePlatform } from './MessageTriggerFields';
import { messageTriggerChats } from '../../../../shared/flowMessageTrigger';
import type { FlowTemplate } from './examples';
import type { FlowDefinition, FlowSetupNeed, SkillType } from '../../../../shared/types';
import { Z_MODAL_NESTED } from '../../config/zLayers';

export interface FlowSetupWizardProps {
  template: FlowTemplate | null;
  t: (key: string) => string;
  onClose: () => void;
  /**
   * Leaving for another view. Distinct from `onClose`, which only drops back to the template
   * gallery still open underneath — that gallery would otherwise sit on top of Settings.
   */
  onNavigateAway: () => void;
  onCreate: (flow: FlowDefinition) => void;
}

export const FlowSetupWizard: React.FC<FlowSetupWizardProps> = ({ template, t, onClose, onNavigateAway, onCreate }) => {
  const locale = useI18nStore((s) => s.locale);
  const openSettingsCategory = useAppStore((s) => s.openSettingsCategory);
  const [flow, setFlow] = useState<FlowDefinition | null>(null);
  const [botConfigured, setBotConfigured] = useState<boolean | null>(null);
  const [connectionNeeds, setConnectionNeeds] = useState<FlowSetupNeed[]>([]);

  useEffect(() => {
    setFlow(template ? template.build(t, locale) : null);
  }, [template, t, locale]);

  const needsBot = useMemo(() => (flow ? analyzeFlow(flow).setup.includes('bot') : false), [flow]);
  const needsYtdlTools = useMemo(() => (flow ? flow.steps.some((s) => s.type === 'youtube_download') : false), [flow]);
  // A string, so typing an answer (a new `flow` every keystroke) does not ask main again.
  const stepTypes = useMemo(() => (flow ? setupCheckSkills(flow).join(' ') : ''), [flow]);

  useEffect(() => {
    if (!needsBot) { setBotConfigured(true); return; }
    let alive = true;
    setBotConfigured(null);
    void Promise.all([
      telegramApi.getSettings(),
      lineApi.getSettings(),
      ...SOCKET_BOT_PLATFORMS.map((platform) => socketBotApi.getSettings(platform)),
    ]).then(([tg, ln, ...socket]) => {
      // A socket bot counts once every secret it signs in with is saved (Slack has two).
      const socketReady = socket.some((s) => s !== null && Object.values(s.secrets).every((secret) => secret?.has));
      if (alive) setBotConfigured(tg.hasToken || ln.hasChannelAccessToken || socketReady);
    });
    return () => { alive = false; };
  }, [needsBot]);

  // A mailbox or the LINE reader that is not set up yet stops the flow at its first run, after
  // "Add" said nothing: the same check "Create with AI" runs before it builds, asked of main.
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
  const missingNames = missing.map((v) => v.label || v.key).join(', ');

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

  const goToSettings = (): void => { openSettingsCategory('bots'); onNavigateAway(); };
  const goToConnectors = (): void => { openSettingsCategory(setupNeedsCategory(connectionNeeds)); onNavigateAway(); };

  const folderError = (value: string): string | undefined =>
    value.trim() && !isUsableWatchFolder(value) ? t('flow.trigger.file.folderInvalid') : undefined;

  const connectionList = new Intl.ListFormat(locale, { type: 'conjunction' })
    .format(connectionNeeds.map((need) => t(`flow.build.need.${need}`)));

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

        {needsBot && botConfigured === false && (
          <Alert color="var(--mantine-color-warning)" icon={<TriangleExclamationPoint size={14} />} p="xs">
            <Stack gap={6}>
              <Text fz="xs" style={{ lineHeight: 1.6 }}>
                {t(template.category === 'command'
                  ? 'flow.setup.needsBot.command'
                  : 'flow.setup.needsBot.push')}
              </Text>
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

        {questions.length === 0 ? (
          <Text fz="sm" c="var(--text-muted)">{t('flow.setup.nothingToSetUp')}</Text>
        ) : (
          <Stack gap="sm">
            {questions.map((variable) => (variable.key === MESSAGE_CHATS_QUESTION_KEY ? (
              <MessageChatsField
                key={variable.key}
                platform={messageSourcePlatform(flow.trigger)}
                chats={messageTriggerChats(flow.trigger)}
                onChange={(chats) => setFlow((f) => (f ? withMessageChats(f, chats) : f))}
                t={t}
                label={variable.question || variable.label}
                variables={variables}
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
                onBeforeNavigate={onNavigateAway}
                t={t}
              />
            )))}
          </Stack>
        )}

        {missing.length > 0 && (
          <Group gap={6} align="center" wrap="nowrap">
            <TriangleExclamationPoint size={13} color="var(--warning-text)" style={{ flexShrink: 0 }} />
            <Text fz="xs" c="var(--text-muted)">{t('flow.setup.missingPrefix')}{missingNames}</Text>
          </Group>
        )}

        <Group justify="flex-end">
          {/* Not "cancel": this drops back into the still-open template gallery. */}
          <Button variant="default" size="xs" onClick={onClose}>{t('flow.setup.back')}</Button>
          <Button variant="filled" size="xs" disabled={missing.length > 0} onClick={() => onCreate(flow)}>
            {t('flow.setup.add')}
          </Button>
        </Group>
      </Stack>
    </AppModal>
  );
};
