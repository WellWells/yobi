import { AsyncLocalStorage } from 'node:async_hooks';
import { changedFields, editableValues, readFormEdits } from '../../../shared/actionForm';
import type { ActionForm, ConfirmReply, FormAnswer, FormEdits, FormPreviewReply, FormText } from '../../../shared/actionForm';
import type { ApprovedFacts } from '../../mcp/approvedFacts';
import { approvedCall, markApprovedCall } from './confirmEdits';
import type { Args, FormContext, ToolContract } from './toolContracts';

type Errors = Record<string, FormText>;
type StillOpen = Extract<ConfirmReply, { errors: Errors }>;

export interface ConfirmReview {
  readonly form: ActionForm | null;
  compose: () => Promise<ActionForm | null>;
  preview: (answer: unknown) => Promise<Exclude<FormPreviewReply, { gone: true }>>;
  approve: (answer: unknown) => Promise<{ ok: true; commit: () => void } | StillOpen>;
}

export interface ReviewedCall {
  request: object;
  args: Args;
  contract: Required<Pick<ToolContract, 'compose' | 'applyEdits'>>;
  context: FormContext;
  refused: (args: Args, typed: readonly string[]) => Promise<FormText | null>;
  log: (line: string) => void;
}

const whole = (key: FormText): StillOpen => ({ ok: false, errors: { '': key } });
const UNREADABLE: FormText = { key: 'agent.confirm.form.error.unreadable' };
const CHANGED: FormText = { key: 'agent.confirm.form.error.changed' };
const UNCHECKED: FormText = { key: 'agent.confirm.form.error.unchecked' };

function readAnswer(raw: unknown): FormAnswer | null {
  if (!raw || typeof raw !== 'object') return null;
  const { rev, edits, restore } = raw as Partial<Record<keyof FormAnswer, unknown>>;
  if (!Number.isInteger(rev) || !edits || typeof edits !== 'object') return null;
  return { rev: rev as number, edits: edits as FormEdits, ...(restore === true ? { restore } : {}) };
}

function fieldErrors(form: ActionForm, edits: FormEdits): Errors {
  const errors: Errors = {};
  for (const field of form.fields) {
    const value = edits[field.key];
    if (value === undefined) continue;
    if (field.required && (Array.isArray(value) ? value.length === 0 : typeof value === 'string' && value.trim() === '')) {
      errors[field.key] = { key: 'agent.confirm.form.error.required' };
    } else if ((field.type === 'text' || field.type === 'multiline') && field.max !== undefined && [...value as string].length > field.max) {
      errors[field.key] = { key: 'agent.confirm.form.error.tooLong', vars: { max: String(field.max) } };
    }
  }
  return errors;
}

export function createConfirmReview({ request, args: proposed, contract, context, refused, log }: ReviewedCall): ConfirmReview {
  let first: ActionForm | null = null;
  let current: { form: ActionForm; args: Args } | null = null;
  let typed: readonly string[] = [];

  const layOut = async (args: Args): Promise<ActionForm | null> => {
    const made = await contract.compose(args, context);
    if (!made) return null;
    const form = { ...made, rev: (current?.form.rev ?? 0) + 1 };
    current = { form, args };
    first ??= form;
    return form;
  };

  const layOutAgain = async (shown: { form: ActionForm; args: Args }): Promise<ActionForm | null> => {
    const form = await layOut(shown.args);
    if (form && first) {
      const before = first;
      const byUser = changedFields(before, editableValues(shown.form));
      first = { ...form, fields: form.fields.map((field) => (byUser.includes(field.key) ? before.fields.find(({ key }) => key === field.key) ?? field : field)) };
    }
    return form;
  };

  const apply = async (shown: { form: ActionForm; args: Args }, edits: FormEdits): Promise<{ args: Args; typed: readonly string[]; facts?: ApprovedFacts } | { errors: Errors; stale?: boolean }> => {
    const wrong = fieldErrors(shown.form, edits);
    if (Object.keys(wrong).length > 0) return { errors: wrong };
    const edited = await contract.applyEdits(shown.args, edits, shown.form, context);
    if ('errors' in edited) {
      const stale = '' in edited.errors || shown.form.fields.some((field) => field.type === 'files' && field.key in edited.errors);
      return { errors: edited.errors, stale };
    }
    const named = [...typed, ...edited.typed ?? []];
    const why = await refused(edited.args, named);
    return why ? { errors: { '': why } } : { args: edited.args, typed: named, ...(edited.facts ? { facts: edited.facts } : {}) };
  };

  const refusal = async (shown: { form: ActionForm; args: Args }, { errors, stale }: { errors: Errors; stale?: boolean }): Promise<StillOpen> => {
    const form = stale ? await layOutAgain(shown) : null;
    return { ok: false, errors, ...(form ? { form } : {}) };
  };

  const unlessItThrows = async <T>(work: () => Promise<T>): Promise<T | StillOpen> => {
    try {
      return await work();
    } catch (err) {
      log(`⚠️ [Agent] a confirmation form could not be checked: ${err instanceof Error ? err.name : 'error'}`);
      return whole(UNCHECKED);
    }
  };

  const asTheRun = AsyncLocalStorage.snapshot();

  return {
    get form() { return current?.form ?? null; },
    compose: () => asTheRun(layOut, proposed),

    preview: (raw) => asTheRun(unlessItThrows, async () => {
      const answer = readAnswer(raw);
      if (!answer || !current) return whole(UNREADABLE);
      const shown = current;
      if (answer.restore) {
        const form = await layOut(proposed);
        if (!form) return whole(UNCHECKED);
        first = form;
        typed = [];
        return { ok: true as const, form };
      }
      if (Object.keys(answer.edits).length === 0) return { ok: true as const, form: shown.form };
      if (answer.rev !== shown.form.rev) return { ...whole(CHANGED), form: shown.form };
      const edits = readFormEdits(shown.form, answer.edits);
      if (!edits) return whole(UNREADABLE);
      if (changedFields(shown.form, edits).length === 0) return { ok: true as const, form: shown.form };
      const applied = await apply(shown, edits);
      if ('errors' in applied) return refusal(shown, applied);
      const form = await layOut(applied.args);
      if (!form) return whole(UNCHECKED);
      typed = applied.typed;
      return { ok: true as const, form };
    }),

    approve: (raw) => asTheRun(unlessItThrows, async () => {
      const answer = readAnswer(raw);
      if (!answer || !current || !first) return whole(UNREADABLE);
      const shown = current;
      const original = first;
      if (answer.rev !== shown.form.rev) return { ...whole(CHANGED), form: shown.form };
      const edits = readFormEdits(shown.form, answer.edits);
      if (!edits) return whole(UNREADABLE);
      const applied = await apply(shown, edits);
      if ('errors' in applied) return refusal(shown, applied);
      const moved = changedFields(shown.form, edits);
      if (shown.form.fields.some((field) => field.live && moved.includes(field.key))) {
        const form = await layOut(applied.args);
        typed = applied.typed;
        return { ...whole(CHANGED), ...(form ? { form } : {}) };
      }
      const approved = { ...approvedCall(proposed, original, shown.form, edits, applied.args), ...(applied.facts ? { facts: applied.facts } : {}) };
      return { ok: true as const, commit: () => markApprovedCall(request, approved) };
    }),
  };
}
