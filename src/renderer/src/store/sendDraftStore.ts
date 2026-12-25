import { create } from 'zustand';
import { editableValues } from '../../../shared/actionForm';
import type { ActionForm, ConfirmReply, FormEdits, FormField, FormPreviewReply, FormText } from '../../../shared/actionForm';
import { formatAddress, parseAddressList } from '../../../shared/mailAddress';
import { windowApi } from '../api/electronApi';

export interface MomentHalves { day: string; time: string; of: string }

export interface SendDraft {
  form: ActionForm;
  first: FormEdits;
  edits: FormEdits;
  touched: readonly string[];
  typed: Record<string, string>;
  halves: Record<string, MomentHalves>;
  errors: Record<string, FormText>;
  refusedAt: number;
  refreshing: boolean;
  sending: boolean;
  notice: 'changed' | 'offline' | 'kept' | 'unpicked' | null;
  unsure: boolean;
}

export type SendOutcome = 'sent' | 'gone' | 'open';

interface SendDraftState {
  drafts: Record<string, SendDraft>;
  start: (id: string, form: ActionForm, onGone: () => void) => void;
  edit: (id: string, key: string, value: FormEdits[string]) => void;
  editMoment: (id: string, key: string, halves: MomentHalves) => void;
  type: (id: string, key: string, text: string, error?: FormText) => void;
  restore: (id: string) => void;
  keep: (id: string) => void;
  unpicked: (id: string) => void;
  offline: (id: string) => void;
  send: (id: string) => Promise<SendOutcome>;
  drop: (id: string) => void;
}

const TYPING_PAUSE_MS = 600;
const STILL_HERE_MS = 2 * 60_000;

interface Link {
  onGone: () => void;
  timer?: ReturnType<typeof setTimeout>;
  running?: Promise<void>;
  again: boolean;
  behind: boolean;
  restoring: SendDraft | null;
  since: Set<string>;
  heardAt: number;
}
const links = new Map<string, Link>();

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isWritten = (field: FormField): boolean => field.type === 'text' || field.type === 'multiline' || field.type === 'addresses';

export function isEdited(draft: SendDraft): boolean {
  return draft.touched.some((key) => key in draft.edits && !same(draft.edits[key], draft.first[key]))
    || Object.values(draft.typed).some((text) => text.trim() !== '');
}

function onto(form: ActionForm, draft: Pick<SendDraft, 'edits' | 'touched'>, sent?: FormEdits): FormEdits {
  const next = editableValues(form);
  for (const field of form.fields) {
    const mine = draft.edits[field.key];
    if (!(field.key in next) || mine === undefined) continue;
    const byHand = draft.touched.includes(field.key) && (!sent || isWritten(field));
    if (!byHand && (!sent || same(mine, sent[field.key]))) continue;
    if (field.type === 'choice' && !field.options.some((option) => option.value === mine)) continue;
    next[field.key] = field.type === 'files' ? field.value.map((file) => file.id).filter((id) => (mine as string[]).includes(id)) : mine;
  }
  return next;
}

function factsOf(form: ActionForm, edits: FormEdits): string {
  return JSON.stringify([form.notices ?? [], form.previous ?? {}, form.fields.map((field) => {
    const value = edits[field.key] ?? field.value;
    const shown = field.type === 'choice' ? field.options.find((option) => option.value === value)
      : field.type === 'files' && edits[field.key] ? field.value.filter((file) => (value as string[]).includes(file.id)) : value;
    return [field.key, field.editable, field.hint ?? null, shown];
  })]);
}

function finished(draft: SendDraft): Pick<SendDraft, 'edits' | 'touched' | 'typed' | 'errors'> {
  const edits = { ...draft.edits };
  const typed = { ...draft.typed };
  const errors: Record<string, FormText> = {};
  for (const field of draft.form.fields) {
    if (!field.editable) continue;
    const { key } = field;
    if (field.type === 'addresses') {
      const read = parseAddressList(typed[key] ?? '');
      const held = edits[key] as string[];
      edits[key] = withAddresses(held, read.addresses.map(formatAddress));
      typed[key] = read.bad.join(', ');
      const bad = [...held.filter((one) => parseAddressList(one).bad.length > 0), ...read.bad];
      if (bad.length > 0) errors[key] = { key: 'agent.confirm.form.error.address', vars: { address: bad[0] } };
    }
    const value = edits[key];
    const empty = typeof value === 'string' ? value.trim() === '' : Array.isArray(value) && value.length === 0;
    if (field.required && empty && !errors[key]) errors[key] = { key: 'agent.confirm.form.error.required' };
    if ((field.type === 'text' || field.type === 'multiline') && field.max !== undefined && [...value as string].length > field.max) {
      errors[key] = { key: 'agent.confirm.form.error.tooLong', vars: { max: field.max.toLocaleString() } };
    }
  }
  const added = Object.keys(edits).filter((key) => !draft.touched.includes(key) && !same(edits[key], draft.edits[key]));
  return { edits, touched: [...draft.touched, ...added], typed, errors };
}

export function withAddresses(held: readonly string[], added: readonly string[]): string[] {
  const bare = (one: string): string => (parseAddressList(one).addresses[0]?.address ?? one).toLowerCase();
  const next = [...held];
  for (const one of added) if (!next.some((other) => bare(other) === bare(one))) next.push(one);
  return next;
}

export const useSendDraftStore = create<SendDraftState>((set, get) => {
  const patch = (id: string, part: Partial<SendDraft>): void => set((state) => (
    state.drafts[id] ? { drafts: { ...state.drafts, [id]: { ...state.drafts[id], ...part } } } : state));

  const refresh = (id: string): Promise<void> => {
    const link = links.get(id);
    if (!link) return Promise.resolve();
    clearTimeout(link.timer);
    link.timer = undefined;
    if (link.running) {
      link.again = true;
      return link.running;
    }
    const run = async (): Promise<void> => {
      let askedOver = false;
      do {
        link.again = false;
        const asked = get().drafts[id];
        if (!asked) return;
        const { behind, restoring } = link;
        link.behind = false;
        link.restoring = null;
        const reply = await ask(id, asked.form, asked.edits, restoring !== null);
        link.heardAt = Date.now();
        const draft = get().drafts[id];
        if (!draft || links.get(id) !== link) return;
        if (reply && !reply.ok && reply.gone) {
          link.onGone();
          return;
        }
        if (link.restoring) {
          link.behind ||= behind;
          continue;
        }
        if (reply === null) {
          link.behind ||= behind;
          patch(id, { notice: 'offline' });
          return;
        }
        if (reply.ok && restoring) {
          const touched = takeFirst(id, draft, reply.form, restoring);
          if (behind && reply.form.fields.some((field) => field.live && touched.includes(field.key))) {
            link.behind = true;
            link.again = true;
          }
        } else if (reply.ok) take(id, draft, reply.form, asked.edits, behind);
        else {
          if (reply.form) {
            patch(id, {
              form: reply.form,
              edits: onto(reply.form, draft),
              ...(factsOf(reply.form, {}) === factsOf(draft.form, {}) ? {} : { notice: 'changed' as const }),
            });
          }
          if (reply.form && !askedOver) {
            askedOver = true;
            link.behind = true;
            link.again = true;
          } else if (behind || restoring) {
            link.behind ||= behind;
            patch(id, { errors: { ...typedErrors(draft), ...reply.errors } });
          }
        }
      } while (link.again);
    };
    patch(id, { refreshing: true });
    link.running = run().finally(() => {
      link.running = undefined;
      patch(id, { refreshing: false });
    });
    return link.running;
  };

  const take = (id: string, draft: SendDraft, form: ActionForm, sent: FormEdits, behind: boolean): void => {
    if (form.rev < draft.form.rev) return;
    patch(id, {
      form,
      edits: onto(form, draft, sent),
      ...(behind ? { errors: typedErrors(draft) } : {}),
      ...(draft.notice === 'offline' ? { notice: null } : {}),
    });
  };

  const takeFirst = (id: string, draft: SendDraft, form: ActionForm, pressed: SendDraft): readonly string[] => {
    const since = links.get(id)?.since;
    const touched = draft.touched.filter((key) => since?.has(key) || !same(draft.edits[key], pressed.edits[key]));
    patch(id, {
      form,
      first: editableValues(form),
      edits: onto(form, { edits: draft.edits, touched }),
      touched,
      typed: draft.typed === pressed.typed ? {} : draft.typed,
      errors: {},
      notice: null,
    });
    return touched;
  };

  const stillHere = async (id: string, link: Link): Promise<void> => {
    const draft = get().drafts[id];
    if (!draft || Date.now() - link.heardAt < STILL_HERE_MS) return;
    link.heardAt = Date.now();
    const reply = await ask(id, draft.form, {});
    if (reply && !reply.ok && reply.gone && links.get(id) === link) link.onGone();
  };

  return {
    drafts: {},
    start: (id, form, onGone) => {
      if (get().drafts[id]) return;
      const first = editableValues(form);
      links.set(id, { onGone, again: false, behind: false, restoring: null, since: new Set(), heardAt: Date.now() });
      set((state) => ({ drafts: { ...state.drafts, [id]: {
        form, first, edits: first, touched: [], typed: {}, halves: {}, errors: {}, refusedAt: 0, refreshing: false, sending: false, notice: null, unsure: false,
      } } }));
    },
    edit: (id, key, value) => {
      const draft = get().drafts[id];
      const link = links.get(id);
      const field = draft?.form.fields.find((one) => one.key === key);
      if (!draft || !link || !field?.editable || draft.sending || same(draft.edits[key], value)) return;
      const errors = { ...draft.errors };
      delete errors[key];
      delete errors[''];
      link.since.add(key);
      patch(id, {
        edits: { ...draft.edits, [key]: value },
        touched: draft.touched.includes(key) ? draft.touched : [...draft.touched, key],
        errors,
        notice: null,
      });
      if (!field.live) {
        void stillHere(id, link);
        return;
      }
      link.behind = true;
      if (!isWritten(field) && field.type !== 'datetime') {
        void refresh(id);
        return;
      }
      clearTimeout(link.timer);
      link.timer = setTimeout(() => void refresh(id), TYPING_PAUSE_MS);
    },
    editMoment: (id, key, halves) => {
      const draft = get().drafts[id];
      if (!draft || draft.sending) return;
      patch(id, { halves: { ...draft.halves, [key]: halves } });
      get().edit(id, key, halves.of);
    },
    type: (id, key, text, error) => {
      const draft = get().drafts[id];
      if (!draft || draft.sending) return;
      const errors = { ...draft.errors };
      delete errors[key];
      patch(id, { typed: { ...draft.typed, [key]: text }, errors: error ? { ...errors, [key]: error } : errors, notice: null });
      const link = links.get(id);
      if (link) void stillHere(id, link);
    },
    restore: (id) => {
      const draft = get().drafts[id];
      const link = links.get(id);
      if (!draft || !link || draft.sending) return;
      link.restoring = draft;
      link.since = new Set();
      void refresh(id);
    },
    keep: (id) => patch(id, { notice: 'kept' }),
    unpicked: (id) => patch(id, { notice: 'unpicked', refusedAt: (get().drafts[id]?.refusedAt ?? 0) + 1 }),
    offline: (id) => patch(id, { notice: 'offline' }),
    send: async (id) => {
      const draft = get().drafts[id];
      const link = links.get(id);
      if (!draft || !link || draft.sending) return 'open';
      const ready = finished(draft);
      if (Object.keys(ready.errors).length > 0) {
        patch(id, { ...ready, notice: null, refusedAt: draft.refusedAt + 1 });
        return 'open';
      }
      patch(id, { ...ready, sending: true, notice: null });
      if (link.behind || link.running) {
        const before = factsOf(draft.form, ready.edits);
        await refresh(id);
        const now = get().drafts[id];
        if (!now) return 'open';
        if (link.behind || now.notice === 'offline') {
          patch(id, { sending: false, refusedAt: now.refusedAt + 1 });
          return 'open';
        }
        if (factsOf(now.form, now.edits) !== before) {
          patch(id, { sending: false, notice: 'changed', refusedAt: now.refusedAt + 1 });
          return 'open';
        }
      }
      clearTimeout(link.timer);
      const asked = get().drafts[id];
      if (!asked) return 'open';
      const reply = await approve(id, asked);
      const now = get().drafts[id];
      if (reply?.ok) return 'sent';
      if (reply?.gone) return 'gone';
      if (!now) return 'open';
      const refused = { sending: false, refusedAt: now.refusedAt + 1 };
      if (reply === null) patch(id, { ...refused, notice: 'offline', unsure: true });
      else {
        patch(id, {
          ...refused,
          unsure: false,
          errors: reply.errors,
          ...(reply.form ? { form: reply.form, edits: onto(reply.form, now) } : {}),
        });
      }
      return 'open';
    },
    drop: (id) => {
      clearTimeout(links.get(id)?.timer);
      links.delete(id);
      set((state) => {
        if (!state.drafts[id]) return state;
        const { [id]: _dropped, ...drafts } = state.drafts;
        return { drafts };
      });
    },
  };
});

function typedErrors(draft: SendDraft): Record<string, FormText> {
  return Object.fromEntries(Object.entries(draft.errors).filter(([key]) => draft.typed[key]?.trim()));
}

async function ask(id: string, form: ActionForm, edits: FormEdits, restore = false): Promise<FormPreviewReply | null> {
  try {
    return await windowApi.previewAgentConfirm(id, { rev: form.rev, edits, ...(restore ? { restore } : {}) });
  } catch {
    return null;
  }
}

async function approve(id: string, { form, edits }: SendDraft): Promise<ConfirmReply | null> {
  try {
    return await windowApi.respondAgentConfirm(id, 'approve', { rev: form.rev, edits });
  } catch {
    return null;
  }
}
