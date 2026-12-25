import { FORM_TEXT_MAX } from '../../../../shared/actionForm';
import type { ActionForm, FormEdits, FormField, FormFile, FormOption, FormText } from '../../../../shared/actionForm';
import { errorText } from '../../../../shared/errorText';
import { localIsoString } from '../../../../shared/localTime';
import { formatAddress, parseAddressList } from '../../../../shared/mailAddress';
import type { MailAddress } from '../../../../shared/mailAddress';
import type { AgentConfirmRow } from '../../../../shared/types';
import { getLangCache, t } from '../../../i18n';
import type { ApprovedFile, ApprovedMail } from '../../../mail/approvedMail';
import type { OutgoingFile } from '../../../mail/outgoingFiles';
import type { Args, EditedCall, FormContext, StandsFor, ToolCaller } from '../toolContracts';
import { formFileIds } from './formFiles';
import { shownLine } from './lineContractParts';
import { expectedSubject, flat, headerFields, list, mailSource, peopleKey, shownRecipients, shownSender, str } from './mailFacts';

export interface MailFormInput {
  from: string;
  senders: FormOption[];
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  files: readonly OutgoingFile[];
  suggestions: string[];
  notices: AgentConfirmRow[];
}

export interface MailValues {
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  files: string[];
}

const ADDRESS_KEYS = ['to', 'cc', 'bcc'] as const;
const ADDRESSES_MAX = 100;
const ADDRESS_MAX_CHARS = 400;
const SUGGESTIONS_MAX = 50;

function hiddenCount(text: string): number {
  return (text.match(/(?![\n\r\t‌‍])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu) ?? []).length;
}

function hiddenHint(text: string): { hint?: FormText } {
  const count = hiddenCount(text);
  return count > 0 ? { hint: { key: 'agent.confirm.form.mail.hidden', vars: { count: String(count) } } } : {};
}

function shownAddress(one: MailAddress): string {
  const whole = formatAddress(one);
  return hiddenCount(one.name ?? '') > 0 || whole.length > ADDRESS_MAX_CHARS ? one.address : whole;
}

export function shownAddresses(text: string): string[] {
  return parseAddressList(text).addresses.map(shownAddress);
}

export function suggestionsFrom(fields: readonly string[]): string[] {
  const byAddress = new Map<string, string>();
  for (const one of fields.flatMap((field) => parseAddressList(field).addresses)) {
    const key = one.address.toLowerCase();
    if (!byAddress.has(key)) byAddress.set(key, shownAddress(one));
  }
  return [...byAddress.values()].slice(0, SUGGESTIONS_MAX);
}

function fileField(files: readonly OutgoingFile[]): FormField[] {
  if (files.length === 0) return [];
  const refused = files.find((file) => file.refused);
  const ids = formFileIds(files.map((file) => file.raw));
  return [{
    key: 'attachments', type: 'files', editable: true,
    value: files.map(({ name, size, modified }, index): FormFile => ({
      id: ids[index], name: shownLine(name), ...(size === undefined ? {} : { size }), ...(modified === undefined ? {} : { modified }),
    })),
    ...(refused ? { hint: { key: 'agent.confirm.form.mail.fileRefused', vars: { name: shownLine(refused.name) } } } : {}),
  }];
}

export function mailForm(input: MailFormInput): ActionForm | null {
  const body = input.body.replace(/\r\n?/g, '\n');
  const [to, cc, bcc] = ADDRESS_KEYS.map((key) => shownAddresses(input[key]));
  if ([to, cc, bcc].some((field) => field.length > ADDRESSES_MAX) || Math.max(body.length, input.subject.length) > FORM_TEXT_MAX) return null;
  const { suggestions } = input;
  return {
    surface: 'mail',
    rev: 0,
    fields: [
      { key: 'from', type: 'choice', value: input.from, options: input.senders, editable: input.senders.length > 1, required: true },
      { key: 'to', type: 'addresses', value: to, suggestions, editable: true, required: true },
      { key: 'cc', type: 'addresses', value: cc, suggestions, editable: true },
      { key: 'bcc', type: 'addresses', value: bcc, suggestions, editable: true },
      { key: 'subject', type: 'text', value: input.subject, editable: true, required: true, ...hiddenHint(input.subject) },
      { key: 'body', type: 'multiline', value: body, editable: true, ...hiddenHint(body) },
      ...fileField(input.files),
    ],
    ...(input.notices.length > 0 ? { notices: input.notices } : {}),
  };
}

function formValue(form: ActionForm, edits: FormEdits, key: string): FormEdits[string] | undefined {
  if (edits[key] !== undefined) return edits[key];
  const field = form.fields.find((one) => one.key === key);
  return field?.type === 'files' ? field.value.map((file) => file.id) : field?.value;
}

function formAddresses(value: FormEdits[string] | undefined): { addresses: MailAddress[]; bad: string[] } {
  const read = (Array.isArray(value) ? value : []).map(parseAddressList);
  const addresses = new Map(read.flatMap((one) => one.addresses).map((one) => [one.address.toLowerCase(), one]));
  return { addresses: [...addresses.values()], bad: read.flatMap((one) => one.bad) };
}

function fileProblem(form: ActionForm, kept: readonly string[], now: ReadonlyMap<string, OutgoingFile>): FormText | null {
  const field = form.fields.find((one) => one.type === 'files');
  const listed = field?.type === 'files' ? field.value : [];
  for (const file of listed.filter((one) => kept.includes(one.id))) {
    const current = now.get(file.id);
    if (!current || current.refused) return { key: 'agent.confirm.form.mail.fileRefused', vars: { name: file.name } };
    if (current.size !== file.size || current.modified !== file.modified) return { key: 'agent.confirm.form.mail.fileChanged', vars: { name: file.name } };
  }
  return null;
}

export function mailValues(
  edits: FormEdits, form: ActionForm, now: readonly OutgoingFile[],
): { values: MailValues; typed: string[]; approved: ApprovedFile[] } | { errors: Record<string, FormText> } {
  const errors: Record<string, FormText> = {};
  const read = Object.fromEntries(ADDRESS_KEYS.map((key) => [key, formAddresses(formValue(form, edits, key))]));
  for (const key of ADDRESS_KEYS) {
    const { bad } = read[key];
    if (bad.length > 0) errors[key] = { key: 'agent.confirm.form.error.address', vars: { address: shownLine(bad.join(', '), 80) } };
  }
  if (!errors.to && read.to.addresses.length === 0) errors.to = { key: 'agent.confirm.form.error.required' };
  const subject = str(formValue(form, edits, 'subject')).replace(/\s*[\r\n]+\s*/g, ' ').trim();
  if (!subject) errors.subject = { key: 'agent.confirm.form.error.required' };
  const keptIds = formValue(form, edits, 'attachments');
  const kept = Array.isArray(keptIds) ? keptIds : [];
  const ids = formFileIds(now.map((file) => file.raw));
  const byId = new Map(now.map((file, index) => [ids[index], file]));
  const problem = fileProblem(form, kept, byId);
  if (problem) errors.attachments = problem;
  if (Object.keys(errors).length > 0) return { errors };

  const shown = new Set(ADDRESS_KEYS.flatMap((key) => formAddresses(formValue(form, {}, key)).addresses).map((one) => one.address.toLowerCase()));
  const written = ADDRESS_KEYS.flatMap((key) => read[key].addresses).map((one) => one.address);
  const [to, cc, bcc] = ADDRESS_KEYS.map((key) => read[key].addresses.map(formatAddress).join(', '));
  const files = kept.map((id) => byId.get(id)!);
  return {
    values: {
      from: str(formValue(form, edits, 'from')), to, cc, bcc, subject, body: str(formValue(form, edits, 'body')),
      files: files.map((file) => file.raw),
    },
    typed: [...new Set(written.filter((address) => !shown.has(address.toLowerCase())))],
    approved: files.map((file) => ({ size: file.size!, modified: file.modified! })),
  };
}

export async function outgoingFiles(paths: readonly string[], caller: ToolCaller): Promise<OutgoingFile[]> {
  if (paths.length === 0) return [];
  return (await import('../../../mail/outgoingFiles')).inspectFiles(paths, caller.access);
}

export async function refusedFile(paths: readonly string[], caller: ToolCaller): Promise<string | null> {
  return (await outgoingFiles(paths, caller)).find((file) => file.refused)?.refused ?? null;
}

function subjectOrNone(subject: string): string {
  return shownLine(subject) || t(getLangCache(), 'agent.mcp.message.noSubject');
}

export async function precheckMail(args: Args, caller: ToolCaller): Promise<string | null> {
  const live = mailSource();
  if (!live) return null;
  try {
    return await refusedFile((await live.prepare(args)).attachments, caller);
  } catch (err) {
    return errorText(err);
  }
}

export async function composeMail(args: Args, { ledger, caller }: FormContext): Promise<ActionForm | null> {
  const live = mailSource();
  const mail = await live?.prepare(args).catch(() => null);
  if (!live || !mail) return null;
  const { answers, draft } = mail;
  const when = answers?.date ? ` (${localIsoString(answers.date).slice(0, 16).replace('T', ' ')})` : '';
  return mailForm({
    ...mail,
    senders: live.accounts().map((address) => ({ value: address, label: address })),
    files: await outgoingFiles(mail.attachments, caller),
    suggestions: suggestionsFrom(headerFields(ledger)),
    notices: [
      ...(answers ? [{ key: 'replyTo', value: `${subjectOrNone(answers.subject)} — ${shownLine(answers.from)}${when}` }] : []),
      ...(draft ? [{ key: 'draft', value: '', valueKey: 'agent.confirm.form.mail.draftRemoved', vars: { subject: subjectOrNone(draft.subject), account: draft.account } }] : []),
    ],
  });
}

export async function applyMailEdits(args: Args, edits: FormEdits, form: ActionForm, { caller }: FormContext): Promise<EditedCall> {
  const read = mailValues(edits, form, await outgoingFiles(list(args.attachments), caller));
  if ('errors' in read) return read;
  const { from, to, cc, bcc, subject, body, files } = read.values;
  const facts: ApprovedMail = { from, files: read.approved };
  if (!mailSource()?.accounts().includes(from)) return { errors: { from: { key: 'agent.confirm.form.mail.accountGone', vars: { account: from } } } };
  return {
    args: {
      from, to, subject, body,
      ...(cc ? { cc } : {}),
      ...(bcc ? { bcc } : {}),
      ...(files.length > 0 ? { attachments: files } : {}),
      ...(str(args.reply_to) ? { reply_to: args.reply_to } : {}),
      ...(str(args.draft_id) ? { draft_id: args.draft_id } : {}),
    },
    typed: read.typed,
    facts,
  };
}

export async function mailStandsFor(args: Args, { ledger, caller }: FormContext): Promise<StandsFor> {
  const live = mailSource();
  if (!live) throw new Error('the mail connector is not ready');
  const mail = await live.prepare({ ...args, draft_id: undefined });
  if (!str(args.from).trim() && shownSender(args, ledger) !== mail.from) throw new Error(`it would go out from ${mail.from}, which the question would not say; set "from"`);
  if (peopleKey(shownRecipients(args, ledger)) !== peopleKey(mail.to)) throw new Error(`it would go to ${mail.to}, which the question would not say; set "to"`);
  if (flat(expectedSubject(args, ledger)) !== flat(mail.subject)) throw new Error(`its subject would be "${mail.subject}", which the question would not say; set "subject"`);
  const files = await outgoingFiles(mail.attachments, caller);
  const refused = files.find((file) => file.refused);
  if (refused) throw new Error(refused.refused);
  const facts: ApprovedMail = { from: mail.from, files: files.map((file) => ({ size: file.size!, modified: file.modified! })) };
  return { id: JSON.stringify([mail.to, facts]), facts };
}
