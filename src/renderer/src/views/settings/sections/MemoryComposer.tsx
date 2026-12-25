import React, { useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { Plus, Sparkles } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { AppTextarea } from '../../../components/AppTextarea';
import { StatusLine } from '../../../components/StatusLine';
import { useUserMemoryStore } from '../../../store/userMemoryStore';
import { isComposingKey } from '../../../utils/imeKeys';
import { isSendKey } from '../../../utils/touch';
import { memoryRoomLeft, worthSplitting } from '../../../../../shared/userMemory';
import type { MemoryEditFailure } from '../../../../../shared/userMemory';
import { fillTemplate } from '../../../../../shared/fillTemplate';

interface Props {
  usedChars: number;
  onAdd: (text: string) => Promise<MemoryEditFailure | null>;
  onSplit: (text: string) => void;
  t: (key: string) => string;
  locale: string;
}

export const MemoryComposer: React.FC<Props> = ({ usedChars, onAdd, onSplit, t, locale }) => {
  const text = useUserMemoryStore((s) => s.draft);
  const setText = useUserMemoryStore((s) => s.setDraft);
  const [error, setError] = useState<MemoryEditFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const room = memoryRoomLeft(usedChars);
  const length = text.trim().length;
  const overRoom = length > room;
  const canAdd = length > 0 && !overRoom && !saving;

  const submit = async (): Promise<void> => {
    if (!canAdd) return;
    setSaving(true);
    try {
      const failure = await onAdd(text);
      setError(failure);
      if (!failure && useUserMemoryStore.getState().draft === text) setText('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack gap={6}>
      <AppTextarea
        value={text}
        autosize
        minRows={1}
        maxRows={8}
        placeholder={t('settings.memory.add.placeholder')}
        aria-label={t('settings.memory.add')}
        error={overRoom}
        onChange={(event) => {
          setText(event.currentTarget.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === 'Escape' && text) {
            event.preventDefault();
            setText('');
            setError(null);
          }
          if (isSendKey(event)) {
            event.preventDefault();
            void submit();
          }
        }}
      />
      {overRoom && (
        <StatusLine tone="warning">{fillTemplate(t('settings.memory.composer.overRoom'), { room: room.toLocaleString(locale) })}</StatusLine>
      )}
      {error && !overRoom && (
        <StatusLine tone="warning">{t(`settings.memory.error.${error}`)}</StatusLine>
      )}
      {length > 0 && (
        <Group justify="space-between" gap={8} wrap="nowrap">
          <Text fz="var(--font-size-sm)" c={overRoom ? 'var(--error-text)' : 'dimmed'} style={{ fontVariantNumeric: 'tabular-nums' }}>
            {`${length.toLocaleString(locale)} / ${room.toLocaleString(locale)}`}
          </Text>
          <Group gap={8} wrap="nowrap">
            {worthSplitting(text) && (
              <AppButton variant="default" size="xs" leftSection={<Sparkles size={13} />} disabled={saving} onClick={() => onSplit(text)}>
                {t('settings.memory.split')}
              </AppButton>
            )}
            <AppButton variant="filled" size="xs" leftSection={<Plus size={13} />} loading={saving} disabled={!canAdd} onClick={() => { void submit(); }}>
              {t('settings.memory.add')}
            </AppButton>
          </Group>
        </Group>
      )}
    </Stack>
  );
};
