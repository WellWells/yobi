import React, { useEffect, useId } from 'react';
import { Group, Input, SimpleGrid, Stack, Text } from '@mantine/core';
import { Settings } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { AppTextarea } from '../../../components/AppTextarea';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppSegmentedControl } from '../../../components/AppSegmentedControl';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { MultiSelectDropdown } from '../../../components/MultiSelectDropdown';
import { GroupHeader } from '../../../components/GroupHeader';
import { SettingDivider } from '../../../components/SettingDivider';
import { StatusLine } from '../../../components/StatusLine';
import { LlmFieldLabel, LlmOption } from './LlmConfigHelp';
import { LlmTools } from './LlmTools';
import { buildCapturePaletteOptions, withCapturePalette } from './captureConfig';
import { PAIR_FIELDS_FROM } from './fieldLayout';
import { bareOutputUsers, withAnswerText } from './llmOutputUsers';
import { useStepProviderOptions } from './useStepProviderOptions';
import { useAppStore } from '../../../store/appStore';
import { useExportSettingsStore } from '../../../store/exportSettingsStore';
import { useFlowStore } from '../../../store/useFlowStore';
import { useUserMemoryStore } from '../../../store/userMemoryStore';
import {
  BYOK_IMAGE_PROVIDER_LABELS, CAPTURE_WIDTHS, UPLOAD_CAPABLE_PROVIDER_LABELS, captureWidthLabelKey, pickerUrl, snapCaptureWidth,
} from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { parseLlmExportFormats } from '../../../../../shared/fileOutputStep';
import type { SkillConfigProps } from './types';
import { llmFlag, llmLabel } from './llmParams';
import { ImageCompressionField } from './ImageCompressionField';

function useBareOutputUsers(stepId: string, outputKey: string, active: boolean): string {
  return useFlowStore((s) => (active
    ? bareOutputUsers(s.flows.find((flow) => flow.id === s.selectedFlowId), stepId, outputKey).join(', ')
    : ''));
}

function readAnswerTextInLaterSteps(stepId: string, outputKey: string): void {
  const state = useFlowStore.getState();
  const flow = state.flows.find((entry) => entry.id === state.selectedFlowId);
  if (!flow) return;
  const users = new Set(bareOutputUsers(flow, stepId, outputKey));
  flow.steps.forEach((step, index) => {
    if (users.has(index + 1)) state.updateStep(flow.id, step.id, { config: withAnswerText(step, outputKey) });
  });
}

export const LlmConfig: React.FC<SkillConfigProps> = ({ step, onChange, t, insertData, draftButton }) => {
  const provider = pickerUrl(step.config.provider ?? '');
  const providerPicker = useStepProviderOptions(provider, t);
  const openSettingsCategory = useAppStore((s) => s.openSettingsCategory);
  const captureWidth = useExportSettingsStore((state) => state.capture.width);
  const loadExportSettings = useExportSettingsStore((state) => state.load);
  const usesTools = llmFlag(step.config, 'useTools');
  const usesUserMemory = llmFlag(step.config, 'useUserMemory') && !usesTools;
  const userMemoryOff = useUserMemoryStore((s) => s.snapshot !== null && !s.snapshot.enabled);
  const exportWidth = (step.config.exportWidth ?? '').trim();
  const width = snapCaptureWidth(CAPTURE_WIDTHS.find((value) => String(value) === exportWidth) ?? captureWidth);
  const exportFormats = parseLlmExportFormats(step.config.exportFormat);
  const hasExports = exportFormats.length > 0;
  const hasImageExport = exportFormats.some((format) => format !== 'pdf');
  const bareUsers = useBareOutputUsers(step.id, step.outputKey, hasExports);
  const exportId = useId();
  const promptId = useId();
  const sizeLabelId = useId();
  const outputHints = [
    fillTemplate(t('flow.skill.llm.output.hint'), { text: `{{${step.outputKey}.text}}` }),
    ...(hasExports ? [
      fillTemplate(t('flow.skill.llm.exportOutputs.hint'), { files: exportFormats.map((format) => `{{${step.outputKey}.${format}}}`).join(', ') }),
      fillTemplate(t('flow.skill.llm.exportOutput.hint'), { file: `{{${step.outputKey}.file}}` }),
    ] : []),
    ...(hasImageExport ? [fillTemplate(t('flow.skill.llm.exportFallback.hint'), { file: `{{${step.outputKey}.pdf}}` })] : []),
  ];

  useEffect(() => {
    if (hasExports) void loadExportSettings();
  }, [loadExportSettings, hasExports]);

  useEffect(() => {
    if (usesUserMemory) useUserMemoryStore.getState().initialize();
  }, [usesUserMemory]);

  return (
  <Stack gap="xs">
    <Group justify="space-between" align="flex-end" wrap="nowrap" mb={-4}>
      <Input.Label htmlFor={promptId}>{t(llmLabel('prompt'))}</Input.Label>
      <Group gap={6} wrap="nowrap">
        {draftButton?.('prompt', 'flowPrompt', t(llmLabel('prompt')))}
        {insertData}
      </Group>
    </Group>
    {}
    <AppTextarea
      id={promptId}
      data-editor-field="prompt"
      placeholder={t('flow.skill.llm.prompt.placeholder')}
      value={step.config.prompt ?? ''}
      onChange={(e) => onChange({ ...step.config, prompt: e.currentTarget.value })}
      autosize
      minRows={6}
      maxRows={18}
      resize="vertical"
      size="sm"
    />
    <LlmTools step={step} onChange={onChange} t={t} />
    <Stack gap={4}>
      <SelectDropdown
        label={t(llmLabel('provider'))}
        options={providerPicker.options}
        value={provider}
        onChange={(value) => onChange({ ...step.config, provider: value })}
        error={providerPicker.missingKey ? t('flow.skill.llm.providerMissing.hint') : undefined}
        maxDropdownHeight={providerPicker.maxDropdownHeight}
        size="sm"
      />
      {provider === '' && (
        <Text fz="xs" c="var(--text-muted)" data-llm-current-model="">{providerPicker.currentHint}</Text>
      )}
    </Stack>
    <AppTextarea
      label={t(llmLabel('attachments'))}
      placeholder={t('flow.skill.llm.attachments.placeholder')}
      value={step.config.attachments ?? ''}
      onChange={(e) => onChange({ ...step.config, attachments: e.currentTarget.value })}
      autosize
      minRows={1}
      maxRows={4}
      size="sm"
      mono
    />
    {(step.config.attachments ?? '').trim() && (
      <Text fz="xs" c="var(--text-muted)">
        {fillTemplate(t('flow.skill.llm.attachments.hint'), {
          providers: UPLOAD_CAPABLE_PROVIDER_LABELS,
          byok: BYOK_IMAGE_PROVIDER_LABELS,
        })}
      </Text>
    )}
    <Stack gap={4}>
      <LlmFieldLabel htmlFor={exportId} label={t(llmLabel('exportFormat'))} hint={outputHints} t={t} />
      <MultiSelectDropdown
        id={exportId}
        aria-label={t(llmLabel('exportFormat'))}
        placeholder={hasExports ? undefined : t('flow.skill.llm.exportFormat.none')}
        options={[
          { value: 'png', label: 'PNG' },
          { value: 'webp', label: 'WEBP' },
          { value: 'pdf', label: 'PDF' },
        ]}
        value={exportFormats}
        onChange={(values) => onChange({ ...step.config, exportFormat: values.join(',') })}
        clearable
        size="sm"
      />
      {bareUsers && (
        <Stack gap={4} align="flex-start" data-llm-bare-users={bareUsers}>
          <StatusLine tone="warning">
            {fillTemplate(t('flow.skill.llm.exportBareOutput'), { steps: bareUsers, token: `{{${step.outputKey}}}` })}
          </StatusLine>
          <AppButton variant="default" size="compact-xs" onClick={() => readAnswerTextInLaterSteps(step.id, step.outputKey)}>
            {fillTemplate(t('flow.skill.llm.exportBareOutput.fix'), { token: `{{${step.outputKey}.text}}` })}
          </AppButton>
        </Stack>
      )}
    </Stack>
    {hasImageExport && <ImageCompressionField t={t} value={step.config.imageCompression} onChange={(imageCompression) => onChange({ ...step.config, imageCompression })} />}
    {hasExports && (
      <>
        <SimpleGrid type="container" cols={{ base: 1, [PAIR_FIELDS_FROM]: 2 }} spacing="xs" verticalSpacing="xs">
          <Stack gap={4}>
            <Group justify="space-between" wrap="nowrap" mih={22}>
              <Input.Label id={sizeLabelId}>{t(llmLabel('exportWidth'))}</Input.Label>
              {exportWidth && (
                <AppButton
                  variant="subtle"
                  size="compact-xs"
                  onClick={() => onChange({ ...step.config, exportWidth: '' })}
                >
                  {t('flow.skill.llm.paletteCardStyle')}
                </AppButton>
              )}
            </Group>
            <AppSegmentedControl
              aria-labelledby={sizeLabelId}
              value={String(width)}
              options={CAPTURE_WIDTHS.map((value) => ({ value: String(value), label: t(captureWidthLabelKey(value)) }))}
              onChange={(value) => onChange({ ...step.config, exportWidth: value })}
              size="sm"
            />
          </Stack>
          <SelectDropdown
            label={t(llmLabel('palette'))}
            options={[
              { value: '', label: t('flow.skill.llm.paletteCardStyle') },
              ...buildCapturePaletteOptions(t),
            ]}
            value={(step.config.palette ?? '').trim()}
            onChange={(value) => onChange(withCapturePalette(step.config, value))}
            size="sm"
          />
        </SimpleGrid>
        <SimpleGrid type="container" cols={{ base: 1, [PAIR_FIELDS_FROM]: 2 }} spacing="xs" verticalSpacing="xs">
          <AppTextInput
            label={t(llmLabel('exportTitle'))}
            placeholder={t('flow.skill.utility.export.title.placeholder')}
            value={step.config.exportTitle ?? ''}
            onChange={(e) => onChange({ ...step.config, exportTitle: e.currentTarget.value })}
            size="sm"
          />
          <AppTextInput
            label={t(llmLabel('exportFileName'))}
            placeholder={t('flow.skill.utility.export.fileName.placeholder')}
            value={step.config.exportFileName ?? ''}
            onChange={(e) => onChange({ ...step.config, exportFileName: e.currentTarget.value })}
            size="sm"
          />
        </SimpleGrid>
        <LlmOption
          label={t(llmLabel('exportShowProvider'))}
          hint={t('flow.skill.llm.exportShowProvider.hint')}
          t={t}
          checked={llmFlag(step.config, 'exportShowProvider')}
          onChange={(e) => onChange({ ...step.config, exportShowProvider: e.currentTarget.checked ? 'true' : 'false' })}
        />
        <LlmOption
          label={t(llmLabel('exportShowTimestamp'))}
          hint={t('flow.skill.llm.exportShowTimestamp.hint')}
          t={t}
          checked={llmFlag(step.config, 'exportShowTimestamp')}
          onChange={(e) => onChange({ ...step.config, exportShowTimestamp: e.currentTarget.checked ? 'true' : 'false' })}
        />
      </>
    )}
    <SettingDivider my={4} />
    <GroupHeader variant="plain" label={t('flow.skill.llm.executionOptions')} />
    <LlmOption
      label={t(llmLabel('saveToHistory'))}
      hint={t('flow.skill.llm.saveToHistory.hint')}
      t={t}
      checked={llmFlag(step.config, 'saveToHistory')}
      onChange={(e) => onChange({ ...step.config, saveToHistory: e.currentTarget.checked ? 'true' : 'false' })}
    />
    <LlmOption
      label={t(llmLabel('useMemory'))}
      hint={t('flow.skill.llm.useMemory.hint')}
      t={t}
      checked={llmFlag(step.config, 'useMemory')}
      onChange={(e) => onChange({ ...step.config, useMemory: e.currentTarget.checked ? 'true' : 'false' })}
    />
    <LlmOption
      label={t(llmLabel('useUserMemory'))}
      hint={t('flow.skill.llm.useUserMemory.hint')}
      t={t}
      checked={usesUserMemory}
      disabled={usesTools}
      onChange={(e) => onChange({ ...step.config, useUserMemory: e.currentTarget.checked ? 'true' : 'false' })}
    />
    {usesTools && <Text fz="xs" c="var(--text-muted)">{t('flow.skill.llm.useUserMemory.tools')}</Text>}
    {usesUserMemory && userMemoryOff && (
      <Group gap={8} wrap="nowrap" align="flex-start" justify="space-between" data-llm-user-memory-off="">
        <StatusLine tone="warning">{t('flow.skill.llm.useUserMemory.off')}</StatusLine>
        <AppButton
          variant="default"
          size="compact-xs"
          leftSection={<Settings size={12} />}
          onClick={() => openSettingsCategory('memory')}
          style={{ flexShrink: 0 }}
        >
          {t('flow.setup.openSettings')}
        </AppButton>
      </Group>
    )}
    <LlmOption
      label={t(llmLabel('emitFailFlag'))}
      hint={fillTemplate(t('flow.skill.llm.emitFailFlag.hint'), { flag: `{{${step.outputKey}.isFailed}}` })}
      t={t}
      checked={llmFlag(step.config, 'emitFailFlag')}
      onChange={(e) => onChange({ ...step.config, emitFailFlag: e.currentTarget.checked ? 'true' : 'false' })}
    />
  </Stack>
  );
};
