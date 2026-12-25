import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Group, Paper, Stack, Text } from '@mantine/core';
import { TriangleExclamationPoint } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { AppTextarea } from '../../components/AppTextarea';
import { AppTextInput } from '../../components/AppTextInput';
import { AppButton } from '../../components/AppButton';
import { ComposerLayout, composerFieldRows } from '../../components/chat/ComposerLayout';
import { ModelDropdown } from '../../components/chat/ModelDropdown';
import { FlowBuildProgressView } from '../../components/FlowBuildProgress';
import { useHandheld } from '../../hooks/useHandheld';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { announce } from '../../store/announcerStore';
import { isModelGone, useAppStore } from '../../store/appStore';
import { useFlowStore } from '../../store/useFlowStore';
import { useFlowBuildStore, EMPTY_BUILD } from '../../store/useFlowBuildStore';
import type { FlowBuildOutcome, FlowClarification } from '../../../../shared/types';
import { DEFAULT_FLOW_PROVIDER, PROVIDER_URLS } from '../../../../shared/types';
import { flowApi } from '../../api/electronApi';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { isComposingKey } from '../../utils/imeKeys';
import { isSendKey, worksByFinger } from '../../utils/touch';

const DEFAULT_GENERATE_MODEL: string = PROVIDER_URLS[DEFAULT_FLOW_PROVIDER];
const MAX_ISSUE_ROWS = 6;

interface FlowDescribeProps {
  t: (key: string) => string;
  description: string;
  onDescribe: (description: string) => void;
  onOpenFlow: (flowId: string) => void;
  others: React.ReactNode;
}

function newBuildId(): string {
  return `build-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function pageInSight(): boolean {
  return useFlowStore.getState().newFlowOpen && useAppStore.getState().currentView === 'flow';
}

type Screen = 'compose' | 'running' | 'questions' | 'done' | 'failed';

export const FlowDescribe: React.FC<FlowDescribeProps> = ({ t, description, onDescribe, onOpenFlow, others }) => {
  const handheld = useHandheld();
  const field = useRef<HTMLTextAreaElement>(null);
  const [modelUrl, setModelUrl] = useState(DEFAULT_GENERATE_MODEL);
  const [screen, setScreen] = useState<Screen>('compose');
  const [buildId, setBuildId] = useState('');
  const [answers, setAnswers] = useState<string[]>([]);
  const [createdId, setCreatedId] = useState('');
  const build = useFlowBuildStore(useShallow((state) => (buildId ? state.builds[buildId] : undefined)));
  const state = build ?? EMPTY_BUILD;
  const submitted = useRef('');

  const reset = (): void => {
    if (buildId) useFlowBuildStore.getState().clearBuild(buildId);
    setScreen('compose');
    setBuildId('');
    setAnswers([]);
    setCreatedId('');
  };

  const modelTurn = useRef(0);
  const readModel = (): void => {
    const turn = ++modelTurn.current;
    void flowApi.getAiUrl().then((url) => {
      if (turn === modelTurn.current) setModelUrl(url.trim() || DEFAULT_GENERATE_MODEL);
    }).catch(() => { });
  };
  const pickModel = (url: string): void => {
    modelTurn.current += 1;
    setModelUrl(url);
  };

  const asked = useFlowStore((s) => s.newFlowAsked);
  useEffect(() => {
    if (screen === 'done') reset();
    readModel();
  }, [asked]);
  const modelGone = useAppStore((s) => isModelGone(s, modelUrl));
  useEffect(() => {
    if (modelGone) readModel();
  }, [modelGone]);

  const compose = screen === 'compose';
  useEffect(() => {
    if (compose && pageInSight() && !worksByFinger()) field.current?.focus();
  }, [asked, compose]);

  const start = async (text: string, replies?: FlowClarification[]): Promise<void> => {
    if (buildId) useFlowBuildStore.getState().clearBuild(buildId);
    const id = newBuildId();
    setBuildId(id);
    setScreen('running');
    submitted.current = text;
    const outcome: FlowBuildOutcome = await useFlowStore.getState().buildFlow(text, id, replies, modelUrl).catch((err: unknown) => ({
      status: 'failed' as const,
      phase: 'build' as const,
      error: err instanceof Error ? err.message : String(err),
    }));
    if (outcome.status === 'questions') {
      const said = fillTemplate(t('flow.build.questions.title'), { count: String(outcome.questions.length) });
      setAnswers(outcome.questions.map(() => ''));
      setScreen('questions');
      announce(said);
      if (!pageInSight()) showAppNotice({ title: t('flow.generate.queueLabel'), message: said, level: 'info' });
    } else if (outcome.status === 'created') {
      setCreatedId(outcome.flow.id);
      setScreen('done');
      onDescribe('');
      announce(fillTemplate(t('flow.build.done.title'), { name: outcome.flow.name }));
    } else {
      setScreen('failed');
    }
  };

  const canSend = Boolean(description.trim());
  const send = (): void => { if (canSend) void start(description.trim()); };
  const sendAnswers = (): void => {
    void start(submitted.current, state.questions.map((question, index) => ({ question, answer: (answers[index] ?? '').trim() })));
  };

  const issueRows = useMemo(() => (state.report?.issues ?? []).slice(0, MAX_ISSUE_ROWS), [state.report]);
  const answersReady = answers.length > 0 && answers.every((answer) => answer.trim().length > 0);

  if (compose) {
    const model = (
      <ModelDropdown value={modelUrl} onChange={pickModel} tooltipLabel={t('flow.generate.model.tooltip')} menuDirection="down" />
    );
    return (
      <ComposerLayout
        field={(
          <AppTextarea
            ref={field}
            tone="prompt"
            {...composerFieldRows(handheld)}
            aria-label={t('flow.generate.description.label')}
            placeholder={t('flow.generate.description.label')}
            value={description}
            onChange={(event) => onDescribe(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (isComposingKey(event.nativeEvent) || !isSendKey(event)) return;
              event.preventDefault();
              send();
            }}
          />
        )}
        onFocusField={() => field.current?.focus()}
        options={others}
        model={model}
        note={<Group justify="space-between" gap={4}>{others}{model}</Group>}
        canSend={canSend}
        onSend={send}
      />
    );
  }

  const cancel = <Button variant="default" size="xs" onClick={reset}>{t('dialog.cancel')}</Button>;
  return (
    <Paper data-flow-build="" withBorder radius="lg" p="md" mx={12} my={12} bg="var(--mantine-color-default)">
      <Stack gap="md">
        <Text fz="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} lineClamp={6}>{submitted.current}</Text>
        <FlowBuildProgressView state={state} />

        {screen === 'questions' && (
          <Stack gap="xs">
            <Text fz="sm" fw={600}>
              {fillTemplate(t('flow.build.questions.title'), { count: String(state.questions.length) })}
            </Text>
            {state.questions.map((question, index) => (
              <Stack key={`${index}-${question}`} gap={4}>
                <Text fz="xs">{`${index + 1}. ${question}`}</Text>
                <AppTextInput
                  aria-label={`${index + 1}. ${question}`}
                  value={answers[index] ?? ''}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setAnswers((prev) => {
                      const next = [...prev];
                      next[index] = value;
                      return next;
                    });
                  }}
                  placeholder={t('flow.build.questions.placeholder')}
                />
              </Stack>
            ))}
            <Group justify="flex-end" gap="xs">
              {cancel}
              <AppButton variant="filled" size="xs" disabled={!answersReady} onClick={sendAnswers}>
                {t('flow.build.questions.continue')}
              </AppButton>
            </Group>
          </Stack>
        )}

        {screen === 'done' && state.report && (
          <Stack gap="xs">
            <Text fz="sm" fw={600}>
              {fillTemplate(t('flow.build.done.title'), { name: state.flowName ?? '' })}
            </Text>
            <Text fz="xs" c="var(--text-muted)">
              {fillTemplate(t('flow.build.done.summary'), { steps: String(state.report.steps), tools: String(state.report.skills.length) })}
            </Text>
            {issueRows.length > 0 && (
              <Alert color="var(--mantine-color-warning)" icon={<TriangleExclamationPoint size={14} />} p="xs">
                <Stack gap={2}>
                  <Text fz="xs" fw={600}>{t('flow.build.done.check')}</Text>
                  {issueRows.map((issue) => (
                    <Text key={`${issue.kind}-${issue.step}-${issue.detail}`} fz="xs">
                      {fillTemplate(t(`flow.build.issue.${issue.kind}`), { step: String(issue.step), skill: t(`flow.skill.${issue.skill}`), detail: issue.kind === 'setup' ? t(`flow.build.need.${issue.detail}`) : issue.detail })}
                    </Text>
                  ))}
                </Stack>
              </Alert>
            )}
          </Stack>
        )}
        {screen === 'done' && (
          <Group justify="flex-end">
            <AppButton variant="filled" size="xs" onClick={() => onOpenFlow(createdId)}>
              {t('flow.build.done.open')}
            </AppButton>
          </Group>
        )}

        {screen === 'failed' && (
          <Stack gap="xs">
            <Alert color="var(--mantine-color-error)" icon={<TriangleExclamationPoint size={14} />} p="xs">
              <Stack gap={2}>
                <Text fz="xs" fw={600}>
                  {fillTemplate(t('flow.build.failed.title'), { phase: t(`flow.build.phase.${state.error?.phase ?? 'build'}`) })}
                </Text>
                <Text fz="xs">{state.error?.message ?? ''}</Text>
              </Stack>
            </Alert>
            <Text fz="xs" c="var(--text-muted)">{t('flow.build.failed.next')}</Text>
            <Group justify="flex-end">
              {}
              <AppButton variant="filled" size="xs" onClick={reset}>
                {t('flow.build.failed.edit')}
              </AppButton>
            </Group>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
};
