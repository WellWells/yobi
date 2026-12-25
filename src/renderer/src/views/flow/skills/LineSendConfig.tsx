import React, { useId } from 'react';
import { Stack, Text } from '@mantine/core';
import { AppTextarea } from '../../../components/AppTextarea';
import { LineAccountSelect } from '../../../components/LineAccountSelect';
import { LineSelfRecipientPicker } from '../../../components/LineSelfRecipientPicker';
import { ToggleSwitch } from '../../../components/ToggleSwitch';
import { LINE_SELF_MAX_RECIPIENTS } from '../../../../../shared/botRecipients';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { recipientTokens } from '../../../utils/recipientChoices';
import { FieldLabelRow } from './FieldLabelRow';
import type { SkillConfigProps } from './types';
import { ImageCompressionField } from './ImageCompressionField';

export function lineSendRecipientError(to: string, t: (key: string) => string): string | undefined {
  if (to.includes('{{')) return t('flow.error.lineSendVariableRecipient');
  const count = new Set(recipientTokens(to)).size;
  if (count <= LINE_SELF_MAX_RECIPIENTS) return undefined;
  return fillTemplate(t('flow.error.lineSendTooManyRecipients'), { count: String(count), max: String(LINE_SELF_MAX_RECIPIENTS) });
}

export const LineSendConfig: React.FC<SkillConfigProps> = ({ step, onChange, t, draftButton }) => {
  const messageId = useId();
  const to = step.config.to ?? '';

  return (
    <Stack gap="xs">
      <Text fz="xs" c="dimmed">{t('flow.skill.line_send.hint')}</Text>
      <LineAccountSelect
        value={step.config.account ?? ''}
        onChange={(account) => onChange({ ...step.config, account })}
        label={t('flow.skill.line_send.account')}
        hint={t('flow.skill.line_send.account.hint')}
      />
      <LineSelfRecipientPicker
        ownChatsOnly
        account={step.config.account ?? ''}
        value={to}
        onChange={(next) => onChange({ ...step.config, to: next })}
        label={t('flow.skill.line_send.to')}
        hint={t('flow.skill.line_send.to.hint')}
        error={lineSendRecipientError(to, t)}
      />
      <FieldLabelRow htmlFor={messageId} label={t('flow.skill.line_send.message')}>
        {draftButton?.('message', 'botMessage', t('flow.skill.line_send.message'))}
      </FieldLabelRow>
      <AppTextarea
        id={messageId}
        aria-label={t('flow.skill.line_send.message')}
        placeholder={t('flow.skill.line_send.message.placeholder')}
        value={step.config.message ?? ''}
        onChange={(e) => onChange({ ...step.config, message: e.currentTarget.value })}
        minRows={3}
        maxRows={12}
        autosize
        size="sm"
      />
      {}
      <AppTextarea
        label={t('flow.skill.line_send.attachment')}
        value={step.config.attachment ?? ''}
        onChange={(e) => onChange({ ...step.config, attachment: e.currentTarget.value })}
        minRows={1}
        autosize
        size="sm"
        tone="body"
        mono
      />
      <Text fz="xs" c="dimmed">{t('flow.skill.line_send.attachment.hint')}</Text>
      {step.config.attachment?.trim() && <ImageCompressionField t={t} value={step.config.imageCompression} onChange={(imageCompression) => onChange({ ...step.config, imageCompression })} />}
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
