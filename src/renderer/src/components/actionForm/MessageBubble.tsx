import { Box, Text } from '@mantine/core';
import type { FormField } from '../../../../shared/actionForm';
import { useI18nStore } from '../../store/i18nStore';
import { useSendDraftStore } from '../../store/sendDraftStore';
import type { SendDraft } from '../../store/sendDraftStore';
import { AppTextarea } from '../AppTextarea';
import styles from './actionForm.module.css';
import { saying } from './fields';
import { fieldWords } from './FormRow';

export function MessageBubble({ id, draft, field }: { id: string; draft: SendDraft; field: FormField & { type: 'multiline' | 'text' } }) {
  const t = useI18nStore((s) => s.t);
  const edit = useSendDraftStore((s) => s.edit);
  const { label, error, hint, hidden } = fieldWords(draft, field, t);
  const value = String(draft.edits[field.key] ?? field.value);
  const shown = value || label;
  return (
    <>
      <Box className={styles.bubble} data-field={field.key} data-words={shown}>
        {field.editable ? (
          <AppTextarea
            tone="prompt"
            aria-label={label}
            aria-required={field.required}
            placeholder={label}
            autosize={false}
            minRows={undefined}
            maxRows={undefined}
            rows={1}
            value={value}
            onChange={(event) => edit(id, field.key, event.currentTarget.value)}
            styles={{ input: { padding: 0, color: 'var(--text-primary)' } }}
            {...saying({ error, hint })}
            errorProps={{ display: 'none' }}
            descriptionProps={{ display: 'none' }}
          />
        ) : <Text className={styles.bubbleText}>{value}</Text>}
      </Box>
      {field.editable && !error && !hint && !hidden && <Text className={styles.caption}>{t('agent.confirm.form.editHere')}</Text>}
      {hint && <Text className={styles.caption} aria-hidden={field.editable}>{hint}</Text>}
      {hidden && <Text className={styles.caption} data-tone="warning">{hidden}</Text>}
      {error && <Text className={styles.caption} data-tone="error" aria-hidden={field.editable}>{error}</Text>}
    </>
  );
}
