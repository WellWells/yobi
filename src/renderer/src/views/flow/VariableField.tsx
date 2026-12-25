import React, { useCallback, useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { FileText, Folder, MousePointerClick } from 'lucide-react';
import { AppButton } from '../../components/AppButton';
import { AppNumberInput } from '../../components/AppNumberInput';
import { AppTextInput } from '../../components/AppTextInput';
import { AppTextarea } from '../../components/AppTextarea';
import { LineChatPicker } from '../../components/LineChatPicker';
import { ChatRecipientPicker } from '../../components/ChatRecipientPicker';
import { SelectDropdown } from '../../components/SelectDropdown';
import { systemApi, scraperApi } from '../../api/electronApi';
import { FeedUrlField } from './FeedUrlField';
import { accountOfLineChat } from './setupQuestions';
import { FeedPreview } from './FeedPreview';
import { FeedSkipField } from './FeedSkipField';
import { PriceOptionField } from './PriceOptionField';
import { rssStepFeedUrl, rssStepSkippingBy } from '../../../../shared/feedSkip';
import { showsFeedPreview } from '../../../../shared/feedPreview';
import { priceQueryFor } from '../../../../shared/pricePage';
import { isUnreadableNumber, numberBound, recipientPlatform, settingProblem, variableValuePatch } from '../../../../shared/flowVariables';
import { plainNumber } from '../../../../shared/ifCondition';
import type { FlowVariable, SkillInstance } from '../../../../shared/types';
import { fillTemplate } from '../../../../shared/fillTemplate';

export interface VariableFieldProps {
  variable: FlowVariable;
  onChange: (value: string) => void;
  t: (k: string) => string;
  asQuestion?: boolean;
  onBeforeNavigate?: () => void;
  allVariables?: FlowVariable[];
  onChangeMany?: (patch: Record<string, string>) => void;
  steps?: readonly SkillInstance[];
  error?: string;
}


function problemText(variable: FlowVariable, t: (k: string) => string): string | undefined {
  switch (settingProblem(variable)) {
    case 'blank': return t('flow.variables.required');
    case 'notNumber': return t('flow.variables.number.invalid');
    case 'outOfRange': {
      const { min, max } = variable;
      if (min && max) return fillTemplate(t('flow.variables.number.range'), { min, max });
      return min ? fillTemplate(t('flow.variables.number.min'), { min }) : fillTemplate(t('flow.variables.number.max'), { max: max ?? '' });
    }
    case 'tooMany': return variable.maxItems === '1' ? t('flow.variables.items.one') : fillTemplate(t('flow.variables.items.max'), { max: variable.maxItems ?? '' });
    default: return undefined;
  }
}

export const VariableField: React.FC<VariableFieldProps> = ({
  variable, onChange, t, asQuestion = false, onBeforeNavigate, allVariables, onChangeMany, steps, error: errorOverride,
}) => {
  const label = asQuestion ? (variable.question?.trim() || variable.label) : variable.label;
  const error = errorOverride ?? problemText(variable, t);

  const pickPath = useCallback(async (mode: 'file' | 'folder') => {
    const picked = await systemApi.selectPath({ mode });
    if (picked?.path) onChange(picked.path);
  }, [onChange]);

  const [picking, setPicking] = useState(false);
  const [pickCount, setPickCount] = useState<number | null>(null);
  const pickUrl = variable.pickTarget
    ? (allVariables?.find((v) => v.key === variable.pickUrlKey)?.value ?? '').trim()
    : '';
  const canPick = pickUrl.length > 0 && !pickUrl.includes('{{');
  const writeKeys = variable.pickWriteKeys;
  const handlePick = useCallback(async () => {
    if (!variable.pickTarget || !canPick) return;
    setPicking(true);
    try {
      const res = await scraperApi.pickSelector({ url: pickUrl, target: variable.pickTarget });
      if (!res) return;
      setPickCount(res.count);
      if (variable.pickTarget !== 'list' || !onChangeMany) { onChange(res.selector); return; }
      const patch: Record<string, string> = { [variable.key]: res.itemSelector };
      if (writeKeys?.title) patch[writeKeys.title] = res.titleSelector;
      if (writeKeys?.link) patch[writeKeys.link] = res.linkSelector;
      onChangeMany(patch);
    } finally {
      setPicking(false);
    }
  }, [variable.pickTarget, variable.key, canPick, pickUrl, onChange, onChangeMany, writeKeys]);

  if (variable.type === 'chat') {
    return (
      <ChatRecipientPicker
        value={variable.value}
        onChange={onChange}
        platform={recipientPlatform(variable, allVariables ?? [])}
        label={label}
        hint={variable.hint}
        error={error}
        emptyHint={t('flow.skill.bot.recipients.noPaired')}
        onBeforeNavigate={onBeforeNavigate}
      />
    );
  }

  if (variable.type === 'lineChat') {
    return (
      <LineChatPicker
        account={accountOfLineChat(variable.key, steps ?? [])}
        value={variable.value}
        onChange={onChange}
        label={label}
        {...(variable.required ? { placeholder: t('flow.trigger.message.chats.placeholder') } : {})}
        hint={variable.hint}
      />
    );
  }

  if (variable.type === 'select') {
    const choose = (value: string): void => {
      const patch = allVariables && onChangeMany ? variableValuePatch(allVariables, variable.key, value) : null;
      if (patch && Object.keys(patch).length > 1) onChangeMany!(patch);
      else onChange(value);
    };
    return (
      <Stack gap={4}>
        <SelectDropdown
          label={label}
          options={(variable.options ?? []).map((o) => ({ value: o.value, label: o.label }))}
          value={variable.value}
          onChange={choose}
          size="sm"
          error={error}
        />
        {variable.hint && <Text fz="xs" c="dimmed">{variable.hint}</Text>}
      </Stack>
    );
  }

  if (variable.type === 'number') {
    const numeric = plainNumber(variable.value);
    if (isUnreadableNumber(variable, variable.value)) {
      return (
        <Stack gap={4}>
          <AppTextInput
            label={label}
            value={variable.value}
            onChange={(e) => onChange(e.currentTarget.value)}
            error={error}
            size="sm"
            tone="body"
            mono
          />
          {variable.hint && <Text fz="xs" c="dimmed">{variable.hint}</Text>}
        </Stack>
      );
    }
    return (
      <Stack gap={4}>
        <AppNumberInput
          label={label}
          value={numeric ?? ''}
          onChange={(next) => onChange(next === '' ? '' : String(next))}
          min={numberBound(variable.min)}
          max={numberBound(variable.max)}
          size="sm"
          error={error}
        />
        {variable.hint && <Text fz="xs" c="dimmed">{variable.hint}</Text>}
      </Stack>
    );
  }

  if (variable.type === 'folder' || variable.type === 'file') {
    const isFolder = variable.type === 'folder';
    return (
      <Stack gap={4}>
        <AppTextInput
          label={label}
          value={variable.value}
          onChange={(e) => onChange(e.currentTarget.value)}
          error={error}
          size="sm"
          tone="body"
          mono
          inputContainer={(input) => (
            <Group gap="xs" wrap="nowrap">
              <Box flex={1} miw={0}>{input}</Box>
              <AppButton
                variant="default"
                size="sm"
                leftSection={isFolder ? <Folder size={14} /> : <FileText size={14} />}
                onClick={() => { void pickPath(isFolder ? 'folder' : 'file'); }}
              >
                {t('flow.variables.browse')}
              </AppButton>
            </Group>
          )}
        />
        {variable.hint && <Text fz="xs" c="dimmed">{variable.hint}</Text>}
      </Stack>
    );
  }

  const preview = steps && showsFeedPreview(variable, steps)
    ? <FeedPreview url={variable.value} t={t} />
    : null;

  if (variable.type === 'feed') {
    return (
      <Stack gap={6}>
        <FeedUrlField
          value={variable.value}
          onChange={onChange}
          label={label}
          placeholder={variable.placeholder}
          hint={variable.hint}
          error={error}
          t={t}
        />
        {preview}
      </Stack>
    );
  }

  const skipping = steps ? rssStepSkippingBy(steps, variable.key) : null;
  if (skipping) {
    return (
      <FeedSkipField
        rules={variable.value}
        onRulesChange={onChange}
        feedUrl={rssStepFeedUrl(skipping, allVariables ?? [])}
        provider={skipping.config.skipProvider ?? ''}
        label={label}
        t={t}
      />
    );
  }

  const priced = steps ? priceQueryFor(steps, variable.key, allVariables ?? []) : null;
  if (priced !== null) {
    return <PriceOptionField query={priced} value={variable.value} onChange={onChange} label={label} hint={variable.hint} t={t} />;
  }

  if (variable.multiline) {
    return (
      <Stack gap={4}>
        <AppTextarea
          label={label}
          placeholder={variable.placeholder}
          value={variable.value}
          onChange={(e) => onChange(e.currentTarget.value)}
          error={error}
          size="sm"
          autosize
          minRows={2}
          maxRows={8}
          resize="vertical"
        />
        {variable.hint && <Text fz="xs" c="dimmed">{variable.hint}</Text>}
      </Stack>
    );
  }
  if (variable.pickTarget && allVariables) {
    return (
      <Stack gap={4}>
        <Group gap="xs" wrap="nowrap" align="flex-end">
          <AppTextInput
            label={label}
            placeholder={variable.placeholder}
            value={variable.value}
            onChange={(e) => { onChange(e.currentTarget.value); setPickCount(null); }}
            error={error}
            size="sm"
            tone="body"
            mono
            style={{ flex: 1 }}
          />
          <AppButton
            variant="default"
            size="sm"
            leftSection={<MousePointerClick size={14} />}
            loading={picking}
            disabled={!canPick}
            onClick={() => void handlePick()}
          >
            {t(variable.pickTarget === 'list' ? 'flow.skill.scraper.pickList' : 'flow.skill.scraper.pick')}
          </AppButton>
        </Group>
        {pickCount !== null && (
          <Text fz="xs" c="dimmed">
            {fillTemplate(t('flow.skill.scraper.matchCount'), { count: String(pickCount) })}
          </Text>
        )}
        {variable.hint && <Text fz="xs" c="dimmed">{variable.hint}</Text>}
      </Stack>
    );
  }

  return (
    <Stack gap={4}>
      <AppTextInput
        label={label}
        placeholder={variable.placeholder}
        value={variable.value}
        onChange={(e) => onChange(e.currentTarget.value)}
        error={error}
        size="sm"
        tone={variable.type === 'text' ? undefined : 'body'}
        mono={variable.type !== 'text'}
      />
      {variable.hint && <Text fz="xs" c="dimmed">{variable.hint}</Text>}
      {preview}
    </Stack>
  );
};
