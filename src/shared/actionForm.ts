import type { AgentConfirmRow } from './types';

export type FormSurface = 'mail' | 'message' | 'event';

export interface FormText { key: string; vars?: Record<string, string> }

interface FieldBase {
  key: string;
  editable: boolean;
  required?: boolean;
  live?: boolean;
  hint?: FormText;
}

export interface FormOption { value: string; label: string; detail?: string; told?: string }
export interface FormFile { id: string; name: string; size?: number; modified?: number }

export type FormField =
  | FieldBase & { type: 'text' | 'multiline'; value: string; max?: number }
  | FieldBase & { type: 'addresses'; value: string[]; suggestions?: string[] }
  | FieldBase & { type: 'choice'; value: string; options: FormOption[] }
  | FieldBase & { type: 'datetime'; value: string }
  | FieldBase & { type: 'toggle'; value: boolean }
  | FieldBase & { type: 'files'; value: FormFile[] };

export interface ActionForm {
  surface: FormSurface;
  rev: number;
  fields: FormField[];
  previous?: Record<string, string>;
  notices?: AgentConfirmRow[];
  timeZone?: string;
  version?: string;
}

export type FormEdits = Record<string, string | string[] | boolean>;

export interface FormAnswer { rev: number; edits: FormEdits; restore?: true }

export type ConfirmReply =
  | { ok: true }
  | { ok: false; gone: true }
  | { ok: false; gone?: undefined; errors: Record<string, FormText>; form?: ActionForm };

export type FormPreviewReply =
  | { ok: true; form: ActionForm }
  | { ok: false; gone: true }
  | { ok: false; gone?: undefined; errors: Record<string, FormText>; form?: ActionForm };

export function editableValues(form: ActionForm): FormEdits {
  return Object.fromEntries(form.fields.filter((field) => field.editable).map((field) => [field.key, field.type === 'files' ? field.value.map((file) => file.id) : field.value]));
}

const sameValue = (a: FormEdits[string] | undefined, b: FormEdits[string] | undefined): boolean => (
  Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((one, i) => one === b[i]) : a === b);

export function changedFields(form: ActionForm, edits: FormEdits): string[] {
  const held = editableValues(form);
  return Object.keys(held).filter((key) => key in edits && !sameValue(held[key], edits[key]));
}

export const FORM_TEXT_MAX = 100_000;
const ADDRESSES_MAX = 100;

export function readFormEdits(form: ActionForm, raw: unknown): FormEdits | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const sent = raw as Record<string, unknown>;
  const edits = editableValues(form);
  if (Object.keys(sent).some((key) => !(key in edits))) return null;
  for (const field of form.fields) {
    if (!field.editable || sent[field.key] === undefined) continue;
    const value = sent[field.key];
    if (field.type === 'toggle') {
      if (typeof value !== 'boolean') return null;
      edits[field.key] = value;
    } else if (field.type === 'addresses') {
      if (!Array.isArray(value) || value.length > ADDRESSES_MAX || !value.every((one) => typeof one === 'string' && one.length <= 400)) return null;
      edits[field.key] = [...value as string[]];
    } else if (field.type === 'files') {
      const held = field.value.map((file) => file.id);
      if (!Array.isArray(value) || new Set(value).size !== value.length || !value.every((one) => held.includes(one as string))) return null;
      edits[field.key] = held.filter((id) => value.includes(id));
    } else {
      if (typeof value !== 'string' || value.length > FORM_TEXT_MAX) return null;
      if (field.type === 'choice' && !field.options.some((option) => option.value === value)) return null;
      if (field.type === 'datetime' && value !== '' && !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(value)) return null;
      edits[field.key] = value;
    }
  }
  return edits;
}
