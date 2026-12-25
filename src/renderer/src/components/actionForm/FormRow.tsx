import { useId } from 'react';
import { Box, Text } from '@mantine/core';
import type { ActionForm, FormField, FormText } from '../../../../shared/actionForm';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { useI18nStore } from '../../store/i18nStore';
import type { SendDraft } from '../../store/sendDraftStore';
import styles from './actionForm.module.css';
import { AddressField } from './AddressField';
import { ChoiceField, FilesField, MomentField, MultilineField, TextField, ToggleField } from './fields';
import type { FieldProps } from './fields';
import { fieldLabel, hiddenCharacters, say, shownPrevious, shownValue } from './formText';
import type { Translate } from './formText';

const COUNTED_HERE = new Set(['agent.confirm.form.mail.hidden', 'agent.confirm.form.message.unseen']);
const OF_THE_OLD_TEXT = new Set([
  'agent.confirm.form.message.duplicate', 'agent.confirm.form.message.textUnsendable', 'agent.confirm.form.message.tagDropped', 'agent.confirm.form.error.tooLong',
]);

export interface FieldWords {
  label: string;
  error?: string;
  hint?: string;
  hidden?: string;
}

export function fieldWords(draft: SendDraft, field: FormField, t: Translate): FieldWords {
  const { form, edits, errors } = draft;
  const value = edits[field.key] ?? field.value;
  const written = (field.type === 'text' || field.type === 'multiline') && typeof value === 'string' ? value : null;
  const max = field.type === 'text' || field.type === 'multiline' ? field.max : undefined;
  const tooLong: FormText | undefined = written !== null && max !== undefined && [...written].length > max
    ? { key: 'agent.confirm.form.error.tooLong', vars: { max: max.toLocaleString() } } : undefined;
  const error = errors[field.key] ?? tooLong;
  const outdated = written !== null && written !== field.value && OF_THE_OLD_TEXT.has(field.hint?.key ?? '');
  const hint = field.hint && !COUNTED_HERE.has(field.hint.key) && !outdated ? field.hint : undefined;
  const hidden = written === null ? 0 : hiddenCharacters(written);
  return {
    label: fieldLabel(form, field.key, t),
    ...(error ? { error: say(error, t) } : {}),
    ...(hint ? { hint: say(hint, t) } : {}),
    ...(hidden > 0 ? { hidden: fillTemplate(t('agent.confirm.form.hiddenCharacters'), { count: String(hidden) }) } : {}),
  };
}

function FieldEditor(props: FieldProps<FormField['type']>) {
  const { field } = props;
  switch (field.type) {
    case 'text': return <TextField {...props} field={field} />;
    case 'multiline': return <MultilineField {...props} field={field} minRows={1} />;
    case 'addresses': return <AddressField {...props} field={field} />;
    case 'choice': return <ChoiceField {...props} field={field} />;
    case 'datetime': return <MomentField {...props} field={field} />;
    case 'toggle': return <ToggleField {...props} field={field} />;
    case 'files': return <FilesField {...props} field={field} />;
  }
}

function Previous({ form, field, draft }: { form: ActionForm; field: FormField; draft: SendDraft }) {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const held = form.previous?.[field.key];
  if (held === undefined) return null;
  const before = shownPrevious(field, held, t, locale);
  if (before === shownValue(field, draft.edits[field.key], t, locale)) return null;
  return <Text className={styles.said}>{before ? fillTemplate(t('agent.confirm.form.was'), { value: before }) : t('agent.confirm.form.wasEmpty')}</Text>;
}

export function FormRow({ id, draft, field }: { id: string; draft: SendDraft; field: FormField }) {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const labelId = useId();
  const inputId = useId();
  const { label, error, hint, hidden } = fieldWords(draft, field, t);
  return (
    <Box className={styles.row} data-field={field.key} data-kind={field.editable ? field.type : undefined}>
      {}
      {field.editable && field.type !== 'files'
        ? <Text component="label" id={labelId} htmlFor={inputId} className={styles.label} onMouseDown={(event) => event.preventDefault()}>{label}</Text>
        : <Text id={labelId} className={styles.label}>{label}</Text>}
      <Box className={styles.value}>
        {field.editable || field.type === 'files'
          ? <FieldEditor id={id} field={field} labelId={labelId} inputId={inputId} label={label} error={error} hint={hint} />
          : (
            <>
              <Text className={styles.plain}>{shownValue(field, undefined, t, locale)}</Text>
              {hint && <Text className={styles.said}>{hint}</Text>}
              {error && <Text className={styles.said} data-tone="error">{error}</Text>}
            </>
          )}
        {hidden && <Text className={styles.said} data-tone="warning">{hidden}</Text>}
        <Previous form={draft.form} field={field} draft={draft} />
      </Box>
    </Box>
  );
}
