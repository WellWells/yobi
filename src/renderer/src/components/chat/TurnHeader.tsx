import { Badge, Group, Text, Tooltip } from '@mantine/core';
import { Pencil } from 'lucide-react';
import type { TurnMeta } from '../../../../shared/conversationDoc';
import { isUntypedBuiltinCommand } from '../../../../shared/imageRequest';
import { usageFromMeta } from '../../../../shared/tokenEstimate';
import { useAppStore } from '../../store/appStore';
import { TokenUsageLabel } from './TokenUsageLabel';
import { chatModeLabelKeyForCommand } from '../../config/chatModes';
import { fillTemplate } from '../../../../shared/fillTemplate';

interface TurnHeaderProps {
  meta: TurnMeta;
  formattedTime: string | null;
  awaiting: boolean;
  editedLabel: string | null;
  editUnsent: boolean;
  t: (key: string) => string;
}

export function TurnHeader({ meta, formattedTime, awaiting, editedLabel, editUnsent, t }: TurnHeaderProps) {
  const showTokenUsage = useAppStore((state) => state.showTokenUsage);

  const commandLabel = meta.c && !isUntypedBuiltinCommand(meta.c)
    ? (() => {
      const labelKey = chatModeLabelKeyForCommand(meta.c);
      return labelKey ? t(labelKey) : `/${meta.c}`;
    })()
    : null;

  const usage = usageFromMeta(meta);

  return (
    <Group gap={8} mb={6} align="center">
      {meta.p && (
        <Text fz="var(--font-size-sm)" fw={600} c="var(--text-secondary)">
          {meta.p}
        </Text>
      )}
      {formattedTime && (
        <Text fz="var(--font-size-sm)" c="dimmed">
          {formattedTime}
        </Text>
      )}
      {commandLabel && (
        <Badge variant="light" size="sm">
          {commandLabel}
        </Badge>
      )}
      {awaiting && (
        <Badge variant="light" size="sm">
          {t('agent.question.waiting')}
        </Badge>
      )}
      {meta.fb === 1 && (
        <Badge variant="light" size="sm">
          {t('chat.context.degraded')}
        </Badge>
      )}
      {typeof meta.summarized === 'number' && meta.summarized > 0 && (
        <Badge variant="light" size="sm">
          {fillTemplate(t('chat.context.summarized'), { count: String(meta.summarized) })}
        </Badge>
      )}
      {typeof meta.dropped === 'number' && meta.dropped > 0 && (
        <Badge variant="light" size="sm">
          {fillTemplate(t('chat.context.dropped'), { count: String(meta.dropped) })}
        </Badge>
      )}
      {editedLabel && (
        <Tooltip
          multiline
          maw={300}
          position="bottom"
          label={(
            <>
              <Text fz="inherit">{fillTemplate(t('chat.edit.badgeTooltip'), { time: editedLabel })}</Text>
              <Text fz="inherit">{editUnsent ? t('chat.edit.badgeUnsent') : t('chat.edit.badgeSent')}</Text>
            </>
          )}
        >
          <Badge variant="light" size="sm" leftSection={<Pencil size={10} />}>
            {t('chat.edit.badge')}
          </Badge>
        </Tooltip>
      )}
      {usage && showTokenUsage && (
        <TokenUsageLabel usage={usage} labelKey="chat.tokens.label" t={t} />
      )}
    </Group>
  );
}
