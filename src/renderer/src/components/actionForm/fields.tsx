import { useRef } from 'react';
import type { CSSProperties } from 'react';
import { ActionIcon, Box, Text } from '@mantine/core';
import { FileText, X } from 'lucide-react';
import type { FormField, FormOption } from '../../../../shared/actionForm';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { useHandheld } from '../../hooks/useHandheld';
import { useI18nStore } from '../../store/i18nStore';
import { useSendDraftStore } from '../../store/sendDraftStore';
import { formatByteSize } from '../../utils/byteSize';
import { isComposingKey } from '../../utils/imeKeys';
import { AppTextarea } from '../AppTextarea';
import { AppTextInput } from '../AppTextInput';
import { SelectDropdown } from '../SelectDropdown';
import { ToggleSwitch } from '../ToggleSwitch';
import styles from './actionForm.module.css';
import { optionText, weekdayOf } from './formText';

export interface FieldProps<T extends FormField['type']> {
  id: string;
  field: FormField & { type: T };
  labelId: string;
  inputId: string;
  label: string;
  error?: string;
  hint?: string;
}

export function saying({ error, hint }: { error?: string; hint?: string }) {
  return { error, description: hint, inputWrapperOrder: ['input', 'description', 'error'] as ('input' | 'description' | 'error')[] };
}

const FIELD_PAD = 'var(--field-pad, 0px)';

export const FLAT_INPUT = {
  input: { background: 'transparent', border: 0, paddingBlock: 0, paddingInline: FIELD_PAD, minHeight: 'var(--field-height, 38px)', height: 'var(--field-height, 38px)' },
} satisfies Record<string, CSSProperties>;

const SEARCH_FROM = 9;
const FITS = 44;
const FITS_A_PHONE = 21;
const roomOf = (text: string): number => [...text].reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) > 0x2ff ? 2 : 1), 0);

const useValue = <T extends string | string[] | boolean>(id: string, key: string): T => useSendDraftStore((s) => s.drafts[id]?.edits[key]) as T;
const useEdit = () => useSendDraftStore((s) => s.edit);

export function TextField({ id, field, labelId, inputId, error, hint }: FieldProps<'text' | 'multiline'>) {
  const value = useValue<string>(id, field.key);
  const edit = useEdit();
  return (
    <AppTextarea
      id={inputId}
      tone="prompt"
      aria-labelledby={labelId}
      aria-required={field.required}
      minRows={1}
      maxRows={undefined}
      value={value}
      onChange={(event) => edit(id, field.key, event.currentTarget.value.replace(/\s*[\r\n]+\s*/g, ' '))}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !isComposingKey(event.nativeEvent)) event.preventDefault();
      }}
      styles={{ input: { paddingBlock: 'var(--field-pad-block, 6px)', paddingInline: FIELD_PAD, color: 'var(--text-primary)' } }}
      {...saying({ error, hint })}
    />
  );
}

interface MultilineProps extends Omit<FieldProps<'multiline' | 'text'>, 'labelId' | 'inputId'> {
  inputId?: string;
  minRows: number;
  maxRows?: number;
  placeholder?: string;
}

export function MultilineField({ id, field, label, inputId, error, hint, minRows, maxRows, placeholder }: MultilineProps) {
  const value = useValue<string>(id, field.key);
  const edit = useEdit();
  return (
    <AppTextarea
      id={inputId}
      tone="prompt"
      aria-label={label}
      aria-required={field.required}
      placeholder={placeholder}
      minRows={minRows}
      maxRows={maxRows}
      value={value}
      onChange={(event) => edit(id, field.key, event.currentTarget.value)}
      styles={{ input: { paddingBlock: 'var(--field-pad-block, 6px)', paddingInline: FIELD_PAD, color: 'var(--text-primary)' } }}
      {...saying({ error, hint })}
    />
  );
}

export function ChoiceField({ id, field, labelId, inputId, error, hint }: FieldProps<'choice'>) {
  const t = useI18nStore((s) => s.t);
  const value = useValue<string>(id, field.key);
  const edit = useEdit();
  const handheld = useHandheld();
  const searchable = field.options.length >= SEARCH_FROM;
  const oneLine = handheld && !searchable;
  const chosen = field.options.find((option) => option.value === value);
  const cut = chosen !== undefined && roomOf(oneLine ? optionText(chosen) : chosen.label) > (handheld ? FITS_A_PHONE : FITS);
  const row = (option: FormOption | undefined) => (
    <Box style={{ minWidth: 0 }}>
      <Text fz="var(--font-size-md)" style={{ overflowWrap: 'anywhere' }}>{option?.label}</Text>
      {option?.detail && <Text fz="var(--font-size-sm)" c="var(--text-muted)" style={{ overflowWrap: 'anywhere' }}>{option.detail}</Text>}
    </Box>
  );
  return (
    <SelectDropdown
      id={inputId}
      variant="unstyled"
      aria-labelledby={labelId}
      value={value}
      options={field.options.map((option) => ({ value: option.value, label: oneLine ? optionText(option) : option.label }))}
      onChange={(next) => edit(id, field.key, next)}
      searchable={searchable}
      nothingFoundMessage={t('flow.recipient.noMatch')}
      {...(oneLine ? {} : { renderOption: ({ option }) => row(field.options.find((one) => one.value === option.value)) })}
      styles={{ input: { ...FLAT_INPUT.input, fontSize: 'var(--font-size-md)', textOverflow: 'ellipsis' } }}
      {...saying({ error, hint: [cut && chosen.label, (cut || !oneLine) && chosen?.detail, hint].filter(Boolean).join('\n') || undefined })}
    />
  );
}

const PLAUSIBLE_DAY = /^(?:19|2\d)\d{2}-/;

export function MomentField({ id, field, label, labelId, inputId, error, hint }: FieldProps<'datetime'>) {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const value = useValue<string>(id, field.key);
  const unfinished = useSendDraftStore((s) => s.drafts[id]?.halves[field.key]);
  const editMoment = useSendDraftStore((s) => s.editMoment);
  const [heldDay, heldTime] = value.split('T');
  const timed = (value || field.value).includes('T');
  const { day, time = '' } = unfinished?.of === value ? unfinished : { day: heldDay, time: heldTime };

  const change = (nextDay: string, nextTime: string): void => {
    const whole = PLAUSIBLE_DAY.test(nextDay) && (!timed || nextTime !== '');
    const next = whole ? (timed ? `${nextDay}T${nextTime.slice(0, 5)}` : nextDay) : '';
    editMoment(id, field.key, { day: nextDay, time: nextTime, of: next });
  };
  const said = saying({ error, hint });
  return (
    <Box>
      <Box className={styles.moment} role="group" aria-labelledby={labelId}>
        <AppTextInput
          id={inputId}
          variant="unstyled"
          type="date"
          aria-label={fillTemplate(t('agent.confirm.form.date'), { field: label })}
          value={day}
          onChange={(event) => change(event.currentTarget.value, time)}
          styles={FLAT_INPUT}
          {...said}
          errorProps={{ display: 'none' }}
          descriptionProps={{ display: 'none' }}
        />
        {value && <Text component="span" className={styles.weekday}>{weekdayOf(value, locale)}</Text>}
        {timed && (
          <AppTextInput
            variant="unstyled"
            type="time"
            aria-label={fillTemplate(t('agent.confirm.form.time'), { field: label })}
            value={time}
            onChange={(event) => change(day, event.currentTarget.value)}
            styles={FLAT_INPUT}
            error={Boolean(error)}
          />
        )}
      </Box>
      {}
      {hint && <Text className={styles.said} aria-hidden>{hint}</Text>}
      {error && <Text className={styles.said} data-tone="error" aria-hidden>{error}</Text>}
    </Box>
  );
}

export function ToggleField({ id, field, labelId, inputId, error, hint }: FieldProps<'toggle'>) {
  const value = useValue<boolean>(id, field.key);
  const edit = useEdit();
  return (
    <Box>
      <Box className={styles.toggle}>
        <ToggleSwitch id={inputId} aria-labelledby={labelId} checked={value} onChange={(event) => edit(id, field.key, event.currentTarget.checked)} />
      </Box>
      {hint && <Text className={styles.said}>{hint}</Text>}
      {error && <Text className={styles.said} data-tone="error">{error}</Text>}
    </Box>
  );
}

export function FilesField({ id, field, label, error, hint }: Omit<FieldProps<'files'>, 'labelId' | 'inputId'>) {
  const t = useI18nStore((s) => s.t);
  const held = useSendDraftStore((s) => s.drafts[id]?.edits[field.key]) as string[] | undefined;
  const edit = useEdit();
  const list = useRef<HTMLUListElement>(null);
  const files = field.value.filter((file) => !held || held.includes(file.id));
  const remove = (file: string): void => {
    const at = files.findIndex((one) => one.id === file);
    edit(id, field.key, files.filter((one) => one.id !== file).map((one) => one.id));
    requestAnimationFrame(() => {
      const buttons = list.current?.querySelectorAll('button');
      (buttons?.[Math.min(at, buttons.length - 1)] ?? list.current)?.focus();
    });
  };
  return (
    <Box>
      <Box component="ul" ref={list} className={styles.files} aria-label={label} tabIndex={-1} style={{ outline: 'none' }}>
        {files.length === 0 && <Box component="li" className={styles.file} c="var(--text-muted)">{t('agent.confirm.form.noFiles')}</Box>}
        {files.map((file) => (
          <Box component="li" key={file.id} className={styles.file}>
            <FileText size={16} color="var(--text-muted)" style={{ flexShrink: 0 }} aria-hidden />
            <Text component="span" inherit className={styles.fileName}>{file.name}</Text>
            {file.size !== undefined && <Text component="span" inherit className={styles.fileSize}>{formatByteSize(file.size)}</Text>}
            {field.editable && (
              <ActionIcon variant="subtle" color="gray" size="sm" ml="auto" aria-label={fillTemplate(t('agent.confirm.form.removeFile'), { name: file.name })} onClick={() => remove(file.id)}>
                <X size={14} />
              </ActionIcon>
            )}
          </Box>
        ))}
      </Box>
      {hint && <Text className={styles.said} data-tone="warning">{hint}</Text>}
      {error && <Text className={styles.said} data-tone="error">{error}</Text>}
    </Box>
  );
}
