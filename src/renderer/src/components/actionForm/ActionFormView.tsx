import React, { useEffect, useRef, useState } from 'react';
import { Box, Loader, Stack, Text } from '@mantine/core';
import { CalendarDays, Mail, MessageCircle, Pencil, RotateCcw, Send, Trash } from 'lucide-react';
import type { ActionForm, FormField } from '../../../../shared/actionForm';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { comboLabel, matchesCombo } from '../../../../shared/shortcuts';
import { useHandheld } from '../../hooks/useHandheld';
import { announce } from '../../store/announcerStore';
import { useI18nStore } from '../../store/i18nStore';
import { isEdited, useSendDraftStore } from '../../store/sendDraftStore';
import type { SendDraft } from '../../store/sendDraftStore';
import { isComposingKey } from '../../utils/imeKeys';
import { isMac } from '../../utils/keyLabels';
import { AppButton } from '../AppButton';
import { StatusLine } from '../StatusLine';
import styles from './actionForm.module.css';
import { MultilineField } from './fields';
import { fieldWords, FormRow } from './FormRow';
import { fieldLabel, formAct, say } from './formText';
import type { Translate } from './formText';
import { MessageBubble } from './MessageBubble';

const SEND_KEYS = 'CommandOrControl+Enter';
const COPIES = ['cc', 'bcc'];

const ICONS = { mail: Mail, message: MessageCircle, eventAdd: CalendarDays, eventSave: CalendarDays, eventDelete: Trash } as const;
const SEND_ICONS = { mail: Send, message: Send, eventAdd: CalendarDays, eventSave: Pencil, eventDelete: Trash } as const;

export function formHeading(form: ActionForm, t: Translate): { title: string; icon: React.ReactNode } {
  const act = formAct(form);
  const Icon = ICONS[act];
  return { title: t(`agent.confirm.form.heading.${act}`), icon: <Icon size={18} /> };
}

interface ActionFormViewProps {
  id: string;
  place: 'inline' | 'modal';
  onRespond: (choice: 'approve' | 'deny') => void;
}

export function ActionFormView(props: ActionFormViewProps) {
  const draft = useSendDraftStore((s) => s.drafts[props.id]);
  return draft ? <OpenForm {...props} draft={draft} /> : null;
}

function OpenForm({ id, place, onRespond, draft }: ActionFormViewProps & { draft: SendDraft }) {
  const t = useI18nStore((s) => s.t);
  const restore = useSendDraftStore((s) => s.restore);
  const unpicked = useSendDraftStore((s) => s.unpicked);
  const root = useRef<HTMLDivElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const { form, errors, sending } = draft;
  const act = formAct(form);
  const deleting = act === 'eventDelete';

  useFocusOnRefusal(root, sendButton, draft);
  useSayChanges(draft, t);

  const strays = Object.entries(errors).filter(([key]) => !form.fields.some((field) => field.key === key));
  const zone = form.timeZone && form.timeZone !== Intl.DateTimeFormat().resolvedOptions().timeZone ? form.timeZone : null;
  const notice = draft.notice === 'offline'
    ? t(draft.unsure ? 'agent.confirm.form.notice.unsure' : 'agent.confirm.form.notice.offline')
    : draft.notice === 'changed' || draft.notice === 'unpicked' ? t(`agent.confirm.form.notice.${draft.notice}`)
      : draft.notice === 'kept' ? fillTemplate(t('agent.confirm.form.notice.kept'), { button: t(`agent.confirm.form.deny.${act}`) }) : null;
  const SendIcon = SEND_ICONS[act];

  const approve = (): void => {
    const halfPicked = [...root.current?.querySelectorAll<HTMLInputElement>('[data-kind="choice"] input:not([type="hidden"])') ?? []].some((input) => {
      const field = form.fields.find(({ key }) => key === input.closest<HTMLElement>('[data-field]')?.dataset.field);
      return field?.type === 'choice' && input.value !== field.options.find((option) => option.value === draft.edits[field.key])?.label;
    });
    if (halfPicked) {
      unpicked(id);
      return;
    }
    if (root.current?.contains(document.activeElement)) root.current.focus({ preventScroll: true });
    onRespond('approve');
  };

  return (
    <Box
      ref={root}
      className={styles.form}
      data-form-place={place}
      data-autofocus
      tabIndex={-1}
      aria-busy={draft.refreshing || sending}
      onKeyDownCapture={(event) => {
        if (isComposingKey(event.nativeEvent) || !matchesCombo(event.nativeEvent, SEND_KEYS, [], { isMac })) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) approve();
      }}
    >
      <Stack gap={12}>
        {}
        <Box component="fieldset" disabled={sending} className={styles.fields}>
          <FormBody id={id} draft={draft} />
        </Box>
        {(form.notices?.length || zone) && (
          <Box className={styles.notices}>
            {form.notices?.map((row) => (
              <Box key={`${row.key}-${row.value}`} className={styles.notice}>
                <Text component="span" inherit className={styles.noticeName}>{t(`agent.mcp.confirm.row.${row.key}`)}</Text>
                <Text component="span" inherit style={{ whiteSpace: 'pre-wrap' }}>{row.valueKey ? say({ key: row.valueKey, vars: row.vars }, t) : row.value}</Text>
              </Box>
            ))}
            {zone && <Box px={13}>{fillTemplate(t('agent.confirm.form.timeZone'), { zone })}</Box>}
          </Box>
        )}
        {strays.map(([key, error]) => <StatusLine key={key} tone="error">{say(error, t)}</StatusLine>)}
        {notice && <StatusLine tone="warning">{notice}</StatusLine>}
        {}
        <Box className={styles.buttons} onMouseDown={(event) => event.preventDefault()}>
          {!sending && (
            <Box className={styles.restore}>
              {isEdited(draft) && (
                <AppButton variant="subtle" px={8} leftSection={<RotateCcw size={14} />} onClick={() => {
                  root.current?.focus();
                  restore(id);
                }}>
                  {t('agent.confirm.form.restore')}
                </AppButton>
              )}
              {draft.refreshing && <Loader size={14} color="var(--text-muted)" />}
            </Box>
          )}
          <AppButton variant="default" disabled={sending} onClick={() => onRespond('deny')}>{t(`agent.confirm.form.deny.${act}`)}</AppButton>
          <AppButton
            ref={sendButton}
            color={deleting ? 'red' : undefined}
            loading={sending}
            leftSection={<SendIcon size={14} />}
            title={comboLabel(SEND_KEYS, isMac)}
            aria-keyshortcuts={isMac ? 'Meta+Enter' : 'Control+Enter'}
            onClick={approve}
          >
            {t(`agent.confirm.form.send.${act}`)}
          </AppButton>
        </Box>
      </Stack>
    </Box>
  );
}

const holdsNothing = (draft: SendDraft, field: FormField): boolean => {
  const value = draft.edits[field.key] ?? field.value;
  return (Array.isArray(value) ? value.length === 0 : value === '') && !draft.typed[field.key]?.trim() && !draft.errors[field.key];
};

function FormBody({ id, draft }: { id: string; draft: SendDraft }) {
  const t = useI18nStore((s) => s.t);
  const handheld = useHandheld();
  const sheet = useRef<HTMLDivElement>(null);
  const { form } = draft;
  const [opened, setOpened] = useState<readonly string[]>(() => COPIES.filter((key) => form.fields.some((field) => field.key === key && !holdsNothing(draft, field))));

  const inSight = form.fields.filter((field) => field.editable || !holdsNothing(draft, field));
  const folded = form.surface === 'mail'
    ? inSight.filter((field) => COPIES.includes(field.key) && !opened.includes(field.key) && holdsNothing(draft, field)) : [];
  const unfold = (): void => {
    setOpened(COPIES);
    requestAnimationFrame(() => sheet.current?.querySelector<HTMLInputElement>(`[data-field="${folded[0].key}"] input`)?.focus());
  };

  if (form.surface === 'message') {
    const inChat = inSight.filter((field) => field.type === 'multiline' || field.type === 'files');
    return (
      <Box className={styles.sheet}>
        {inSight.filter((field) => !inChat.includes(field)).map((field) => <FormRow key={field.key} id={id} draft={draft} field={field} />)}
        <Box className={styles.chat}>
          {inChat.map((field) => (field.type === 'multiline' ? <MessageBubble key={field.key} id={id} draft={draft} field={field} /> : null))}
        </Box>
        {inChat.map((field) => (field.type === 'files' ? <FormRow key={field.key} id={id} draft={draft} field={field} /> : null))}
      </Box>
    );
  }

  return (
    <Box ref={sheet} className={styles.sheet} data-boxed={(form.surface === 'event' && form.fields.some((field) => field.editable)) || undefined}>
      {inSight.filter((field) => !folded.includes(field)).map((field) => {
        if (form.surface === 'mail' && field.type === 'multiline') return <Letter key={field.key} id={id} draft={draft} field={field} maxRows={handheld ? undefined : 18} />;
        return (
          <React.Fragment key={field.key}>
            <FormRow id={id} draft={draft} field={field} />
            {field.key === 'to' && folded.length > 0 && (
              <Box className={styles.fold}>
                <AppButton variant="subtle" size="compact-sm" className={styles.foldButton} aria-expanded={false} onClick={unfold}>
                  {folded.map(({ key }) => fieldLabel(form, key, t)).join(t('agent.confirm.form.and'))}
                </AppButton>
              </Box>
            )}
          </React.Fragment>
        );
      })}
    </Box>
  );
}

function Letter({ id, draft, field, maxRows }: { id: string; draft: SendDraft; field: FormField & { type: 'text' | 'multiline' }; maxRows?: number }) {
  const t = useI18nStore((s) => s.t);
  const { label, error, hint, hidden } = fieldWords(draft, field, t);
  return (
    <Box className={styles.letter} data-field={field.key}>
      {field.editable
        ? <MultilineField id={id} field={field} label={label} error={error} hint={hint} minRows={6} maxRows={maxRows} placeholder={label} />
        : <Text className={styles.plain}>{field.value}</Text>}
      {hidden && <Text className={styles.said} data-tone="warning">{hidden}</Text>}
    </Box>
  );
}

function useFocusOnRefusal(root: React.RefObject<HTMLDivElement | null>, sendButton: React.RefObject<HTMLButtonElement | null>, { refusedAt, form, errors }: SendDraft): void {
  const seen = useRef(refusedAt);
  useEffect(() => {
    if (seen.current === refusedAt) return;
    seen.current = refusedAt;
    const active = document.activeElement;
    if (active && active !== document.body && !active.contains(root.current) && !root.current?.contains(active)) return;
    const wrong = form.fields.find((field) => errors[field.key]);
    const row = wrong ? [...root.current?.querySelectorAll<HTMLElement>('[data-field]') ?? []].find((one) => one.dataset.field === wrong.key) : undefined;
    (row?.querySelector<HTMLElement>('input, textarea, select') ?? row?.querySelector('button') ?? sendButton.current)?.focus();
  }, [refusedAt, form, errors, root, sendButton]);
}

function useSayChanges(draft: SendDraft, t: Translate): void {
  const words = draft.form.fields.flatMap((field) => {
    const { label, error, hint, hidden } = fieldWords(draft, field, t);
    return [error, hint, hidden].filter((one) => one !== undefined).map((one) => `${label}: ${one}`);
  });
  const said = useRef(words);
  useEffect(() => {
    const fresh = words.filter((one) => !said.current.includes(one));
    said.current = words;
    for (const one of fresh) announce(one, { together: true });
  });
}
