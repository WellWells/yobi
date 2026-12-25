import type { ActionForm, FormEdits, FormField, FormText } from '../../../../shared/actionForm';
import { fillTemplate } from '../../../../shared/fillTemplate';

export type FormAct = 'mail' | 'message' | 'eventAdd' | 'eventSave' | 'eventDelete';

export function formAct(form: ActionForm): FormAct {
  if (form.surface !== 'event') return form.surface;
  if (!form.fields.some((field) => field.editable)) return 'eventDelete';
  return form.previous ? 'eventSave' : 'eventAdd';
}

export type Translate = (key: string) => string;

export function say(text: FormText, t: Translate): string {
  return fillTemplate(t(text.key), text.vars ?? {});
}

export function fieldLabel(form: ActionForm, key: string, t: Translate): string {
  return t(`agent.confirm.form.${form.surface}.${key}`);
}

export function hiddenCharacters(text: string): number {
  return (text.match(/(?![\n\r\t]|\p{Join_Control})[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu) ?? []).length;
}

export function shownMoment(value: string, locale: string): string {
  const read = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value);
  if (!read) return value;
  const [year, month, day, hour, minute] = read.slice(1).map(Number);
  const moment = new Date(Date.UTC(year, month - 1, day, hour || 0, minute || 0));
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric', weekday: 'short',
    ...(read[4] ? { hour: 'numeric', minute: '2-digit' } as const : {}),
  }).format(moment);
}

export function weekdayOf(value: string, locale: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0];
  return day ? new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'short' }).format(new Date(`${day}T00:00:00Z`)) : '';
}

export function optionText(option: { label: string; detail?: string }): string {
  return option.detail ? `${option.label} (${option.detail})` : option.label;
}

export function shownValue(field: FormField, value: FormEdits[string] | undefined, t: Translate, locale: string): string {
  switch (field.type) {
    case 'toggle': return t((value ?? field.value) === true ? 'agent.confirm.form.yes' : 'agent.confirm.form.no');
    case 'datetime': return shownMoment(String(value ?? field.value), locale);
    case 'choice': {
      const option = field.options.find((one) => one.value === (value ?? field.value));
      return option ? optionText(option) : String(value ?? field.value);
    }
    case 'addresses': return (Array.isArray(value) ? value : field.value).join(', ');
    case 'files': return field.value.filter((file) => !Array.isArray(value) || value.includes(file.id)).map((file) => file.name).join(', ');
    default: return String(value ?? field.value);
  }
}

export function shownPrevious(field: FormField, previous: string, t: Translate, locale: string): string {
  return previous === '' ? '' : shownValue(field, field.type === 'toggle' ? previous === 'true' : field.type === 'addresses' ? [previous] : previous, t, locale);
}

export function copyText(form: ActionForm, edits: FormEdits, typed: Record<string, string>, t: Translate, locale: string): string {
  const held = (field: FormField): string => [shownValue(field, edits[field.key], t, locale), typed[field.key]?.trim()].filter(Boolean).join(', ');
  if (form.surface === 'message') {
    const text = form.fields.find((field) => field.type === 'multiline');
    if (text) return held(text);
  }
  const lines = form.fields.filter((field) => field.type !== 'multiline' && held(field)).map((field) => `${fieldLabel(form, field.key, t)}: ${held(field)}`);
  const texts = form.fields.filter((field) => field.type === 'multiline' && held(field)).map(held);
  return [lines.join('\n'), ...texts].filter(Boolean).join('\n\n');
}
