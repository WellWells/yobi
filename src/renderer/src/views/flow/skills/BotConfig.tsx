import React, { useId } from 'react';
import { Stack, Text } from '@mantine/core';
import { AppTextarea } from '../../../components/AppTextarea';
import { ChatRecipientPicker } from '../../../components/ChatRecipientPicker';
import { LineAccountSelect } from '../../../components/LineAccountSelect';
import { ToggleSwitch } from '../../../components/ToggleSwitch';
import { SelectDropdown } from '../../../components/SelectDropdown';
import type { BotPlatform } from '../../../../../shared/types';
import { LINE_SELF_MAX_RECIPIENTS, botStepTargets } from '../../../../../shared/botRecipients';
import { recipientTokens } from '../../../utils/recipientChoices';
import { flowBotCommand } from '../../../../../shared/flowBotCommand';
import type { SkillConfigProps } from './types';
import { ImageCompressionField } from './ImageCompressionField';
import { FieldLabelRow } from './FieldLabelRow';
import { fillTemplate } from '../../../../../shared/fillTemplate';

const TEMPLATE_RE = /\{\{[^}]+\}\}/;

function buttonsDescKey(platform: BotPlatform | 'auto'): string {
  if (platform === 'line') return 'flow.skill.bot.choices.line.desc';
  if (platform === 'lineSelf') return 'flow.skill.bot.choices.lineSelf.desc';
  if (platform === 'auto') return 'flow.skill.bot.buttons.desc.auto';
  return 'flow.skill.bot.buttons.desc';
}

export type AttachmentType = 'auto' | 'photo' | 'document' | 'video' | 'audio';

export function botAttachmentTypes(platform: BotPlatform | 'auto'): AttachmentType[] {
  if (platform === 'telegram' || platform === 'auto') return ['auto', 'photo', 'document', 'video', 'audio'];
  if (platform === 'line') return [];
  return ['auto', 'photo'];
}

export function lineSelfRecipientOverflow(platform: BotPlatform | 'auto', recipients: string): number | null {
  if (platform !== 'lineSelf') return null;
  const count = recipientTokens(recipients).length;
  return count > LINE_SELF_MAX_RECIPIENTS ? count : null;
}

export const BotConfig: React.FC<SkillConfigProps> = ({ step, onChange, t, flowVariables, flowTrigger, draftButton }) => {
  const messageId = useId();
  const rawPlatform = (step.config.platform ?? '').trim();
  const variablePlatform = TEMPLATE_RE.test(rawPlatform) ? rawPlatform : '';
  const platform = (variablePlatform ? 'auto' : rawPlatform || 'auto') as BotPlatform | 'auto';
  const chatIdsRaw = botStepTargets(step.config);
  const hasAttachment = (step.config.attachment ?? '').trim() !== '';
  const attachmentTypes = botAttachmentTypes(platform);
  const overflow = lineSelfRecipientOverflow(platform, chatIdsRaw);
  const command = flowBotCommand([flowTrigger]);

  return (
    <Stack gap="xs">
      <SelectDropdown
        label={t('flow.skill.bot.platform')}
        options={[
          ...(variablePlatform
            ? [{ value: variablePlatform, label: fillTemplate(t('flow.skill.bot.platform.variable'), { name: variablePlatform }) }]
            : []),
          { value: 'auto', label: t('flow.skill.bot.platform.auto') },
          { value: 'telegram', label: t('flow.skill.bot.platform.telegram') },
          { value: 'line', label: t('flow.skill.bot.platform.line') },
          { value: 'lineSelf', label: t('flow.skill.bot.platform.lineSelf') },
          { value: 'discord', label: t('flow.skill.bot.platform.discord') },
          { value: 'slack', label: t('flow.skill.bot.platform.slack') },
        ]}
        value={variablePlatform || platform}
        onChange={(value) => onChange({ ...step.config, platform: value })}
        size="sm"
      />
      <Text fz="xs" c="dimmed">
        {variablePlatform ? t('flow.skill.bot.platform.variable.hint') : t(`flow.skill.bot.platform.${platform}.hint`)}
      </Text>
      {platform === 'line' && (step.config.attachment ?? '').trim() !== '' && (
        <Text fz="xs" c="var(--warning-text)">{t('flow.skill.bot.platform.line.attachmentWarning')}</Text>
      )}
      {platform === 'lineSelf' && <Text fz="xs" c="dimmed">{t('flow.skill.bot.platform.lineSelf.sendStep')}</Text>}
      {platform === 'lineSelf' && (
        <LineAccountSelect
          value={step.config.account ?? ''}
          onChange={(account) => onChange({ ...step.config, account })}
          label={t('flow.skill.bot.account')}
          hint={t('flow.skill.bot.account.hint')}
        />
      )}
      <ChatRecipientPicker
        account={platform === 'lineSelf' ? step.config.account ?? '' : undefined}
        value={chatIdsRaw}
        onChange={(next) => onChange({ ...step.config, chatIds: next, chatId: '' })}
        platform={platform}
        label={t('flow.skill.bot.recipients')}
        hint={t('flow.skill.bot.recipients.hint')}
        emptyHint={t('flow.skill.bot.recipients.noPaired')}
        blankHint={t('flow.skill.bot.recipients.allPaired')}
        error={overflow === null ? undefined : fillTemplate(t('flow.skill.bot.recipients.tooMany'), {
          count: String(overflow), max: String(LINE_SELF_MAX_RECIPIENTS),
        })}
        offerStepChoices
        variables={flowVariables}
      />
      <FieldLabelRow htmlFor={messageId} label={t('flow.skill.bot.message')}>
        {draftButton?.('message', 'botMessage', t('flow.skill.bot.message'))}
      </FieldLabelRow>
      <AppTextarea
        id={messageId}
        aria-label={t('flow.skill.bot.message')}
        placeholder={t('flow.skill.bot.message.placeholder')}
        value={step.config.message ?? ''}
        onChange={(e) => onChange({ ...step.config, message: e.currentTarget.value })}
        minRows={3}
        maxRows={12}
        autosize
        size="sm"
      />
      {}
      <AppTextarea
        label={t('flow.skill.bot.attachment')}
        placeholder={t('flow.skill.bot.attachment.placeholder')}
        value={step.config.attachment ?? ''}
        onChange={(e) => onChange({ ...step.config, attachment: e.currentTarget.value })}
        minRows={1}
        autosize
        size="sm"
        tone="body"
        mono
      />
      <Text fz="xs" c="dimmed">{t('flow.skill.bot.attachment.hint')}</Text>
      {hasAttachment && <ImageCompressionField t={t} value={step.config.imageCompression} onChange={(imageCompression) => onChange({ ...step.config, imageCompression })} />}
      {attachmentTypes.length > 0 && hasAttachment && (
        <SelectDropdown
          label={t('flow.skill.bot.attachmentType')}
          options={attachmentTypes.map((value) => ({ value, label: t(`flow.skill.bot.attachmentType.${value}`) }))}
          value={attachmentTypes.includes(step.config.attachmentType as AttachmentType) ? step.config.attachmentType! : 'auto'}
          onChange={(value) => onChange({ ...step.config, attachmentType: value })}
          size="sm"
        />
      )}
      {(platform === 'line' || platform === 'auto') && hasAttachment && (
        <AppTextarea
          label={t('flow.skill.bot.preview')}
          description={t('flow.skill.bot.preview.desc')}
          value={step.config.preview ?? ''}
          onChange={(e) => onChange({ ...step.config, preview: e.currentTarget.value })}
          minRows={1}
          autosize
          size="sm"
          tone="body"
          mono
        />
      )}
      {(command || (step.config.buttons ?? '').trim() !== '') && (
        <AppTextarea
          label={t(platform === 'line' || platform === 'lineSelf' ? 'flow.skill.bot.choices' : 'flow.skill.bot.buttons')}
          description={command
            ? fillTemplate(t(buttonsDescKey(variablePlatform ? 'auto' : platform)), { command: `/${command}` })
            : <Text span fz="xs" c="var(--warning-text)">{t('flow.skill.bot.buttons.unused')}</Text>}
          placeholder={t('flow.skill.bot.buttons.placeholder')}
          value={step.config.buttons ?? ''}
          onChange={(e) => onChange({ ...step.config, buttons: e.currentTarget.value })}
          minRows={2}
          autosize
          size="sm"
          tone="body"
          mono
        />
      )}
      <ToggleSwitch
        label={t('flow.skill.bot.emitFailFlag')}
        size="sm"
        checked={step.config.emitFailFlag === 'true'}
        onChange={(e) => onChange({ ...step.config, emitFailFlag: e.currentTarget.checked ? 'true' : 'false' })}
      />
      {step.config.emitFailFlag === 'true' && (
        <Text fz="xs" c="dimmed">
          {fillTemplate(t('flow.skill.bot.emitFailFlag.hint'), { flag: `{{${step.outputKey}.isFailed}}` })}
        </Text>
      )}
    </Stack>
  );
};
