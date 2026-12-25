import type { ActionForm, FormEdits, FormField, FormFile, FormOption, FormText } from '../../../../shared/actionForm';
import { maskEmail } from '../../../../shared/lineAccountName';
import { getLangCache, t } from '../../../i18n';
import type { ApprovedSend } from '../../../line/approvedSend';
import { shownAccountName } from '../../../line/lineAccountShownName';
import { isGoBlank } from '../../../line/lineGoText';
import { normalizeSendText } from '../../../line/lineSendText';
import { asRecord, parseJsonValue } from '../toolContracts';
import type { Args, DescribedRow, EditedCall, FormContext, LedgerView, ReadCaller, StandsFor, ToolCaller } from '../toolContracts';
import { formFileIds } from './formFiles';
import { encryptionRows, escapeText, fileList, mentionList, mentionRows, replyRow, str } from './lineContractParts';
import { check, checkChat, foundAsShown, seenIn, withHeldMentions, without, type Chat } from './lineSendCheck';
import { outgoingFiles } from './mailForm';

const TEXT_MAX = 10_000;
const CHATS_OFFERED = 300;

interface Shown {
  args: Args;
  from: string;
  tags: readonly string[];
}
const shownFor = new WeakMap<Args, Shown>();

interface LeftBehind { to: string; account: string; text: string; own: Args }
const leftBehind = new WeakMap<Args, LeftBehind>();
const CHATS_OWN = ['reply_to', 'mention', 'mention_all', 'allow_duplicate'];

function textProblem(text: string): FormText | null {
  if (isGoBlank(text)) return null;
  if ([...text].length > TEXT_MAX) return { key: 'agent.confirm.form.error.tooLong', vars: { max: String(TEXT_MAX) } };
  try {
    normalizeSendText(text);
    return null;
  } catch {
    return { key: 'agent.confirm.form.message.textUnsendable' };
  }
}

function problem(code: string, args: Args): { field: string; text: FormText } {
  const text = textProblem(str(args.message));
  if (text) return { field: 'text', text };
  const files = fileList(args).length > 0;
  switch (code) {
    case 'CHAT_NOT_FOUND': return { field: 'to', text: { key: 'agent.confirm.form.message.chatNotFound' } };
    case 'CHAT_AMBIGUOUS': return { field: 'to', text: { key: 'agent.confirm.form.message.chatAmbiguous' } };
    case 'E2EE_KEY_MISSING': return { field: 'to', text: { key: 'main.error.lineKeyMissing' } };
    case 'E2EE_DISABLED': return { field: 'to', text: { key: 'main.error.lineSealingOff' } };
    case 'NATIVE_CORE_UNAVAILABLE': return { field: '', text: { key: 'main.error.lineCoreUnavailable' } };
    case 'INVALID_ARGUMENT':
      if (files) return { field: 'files', text: { key: 'agent.confirm.form.message.filesRefused' } };
      if (str(args.reply_to)) return { field: '', text: { key: 'agent.confirm.form.message.quoteRefused' } };
      break;
    default:
  }
  return { field: '', text: { key: 'agent.confirm.form.message.uncheckable' } };
}

function notices(args: Args, account: string, seen: LedgerView): DescribedRow[] {
  const named = account ? { ...args, account } : args;
  return [
    ...(args.as_voice === true && fileList(args).length > 0
      ? [{ key: 'action' as const, value: 'send a LINE voice message', valueKey: 'agent.mcp.confirm.action.sendLineVoice' }]
      : []),
    ...encryptionRows(named, seen),
    ...(str(args.reply_to) ? [replyRow(str(args.reply_to), seen)] : []),
    ...mentionRows(args, seen),
  ];
}

function noticed(rows: readonly { key: string; value: string }[] = []): string {
  return JSON.stringify(rows.filter(({ key }) => key === 'encryption' || key === 'replyTo').map(({ key, value }) => [key, value]));
}

async function rowsOf(read: ReadCaller, tool: string, args: Args, list: (value: unknown) => unknown): Promise<Record<string, unknown>[]> {
  const { text, isError } = await read(tool, args);
  const rows = isError ? null : list(parseJsonValue(text));
  return Array.isArray(rows) ? rows.map(asRecord).filter((row) => row !== null) : [];
}

async function accountOptions(read: ReadCaller, current: string): Promise<FormOption[]> {
  const rows = await rowsOf(read, 'line_accounts', {}, (value) => asRecord(value)?.accounts);
  const usable = rows.filter((row) => row.signed_out !== true || str(row.account) === current);
  if (usable.length < 2) return [];
  const options = usable.map((row) => {
    const label = escapeText(shownAccountName({ kind: row.kind === 'pc' ? 'pc' : 'native', label: str(row.label), name: str(row.name), email: str(row.email) }));
    const detail = [str(row.name), maskEmail(str(row.email))].map(escapeText).filter((one) => one && one !== label).join(' · ');
    return { value: str(row.account), label, ...(detail ? { detail } : {}) };
  });
  if (options.some((option) => option.value === current)) return options;
  return [{ value: '', label: t(getLangCache(), 'agent.confirm.form.message.chooseAccount') }, ...options];
}

function kindOf(type: string, members: unknown): string {
  const strings = getLangCache();
  switch (type) {
    case 'group':
      return typeof members === 'number' ? t(strings, 'agent.confirm.form.message.groupOf', { count: String(members) }) : t(strings, 'flow.skill.line_read.chatGroup.group');
    case 'open': return t(strings, 'flow.skill.line_read.chatGroup.open');
    case 'thread': return t(strings, 'agent.confirm.form.message.thread');
    case 'official': return t(strings, 'flow.skill.line_read.chatGroup.official');
    case 'personal': return t(strings, 'flow.skill.line_read.chatGroup.personal');
    case 'self': return t(strings, 'agent.confirm.form.message.onlyMe');
    default: return '';
  }
}

function tellApart(chats: readonly { option: FormOption; day: string }[]): FormOption[] {
  const shown = ({ label, detail = '' }: FormOption): string => `${label}\n${detail}`;
  const add = (list: typeof chats, more: (one: (typeof chats)[number]) => string): typeof chats => {
    const count = new Map<string, number>();
    for (const { option } of list) count.set(shown(option), (count.get(shown(option)) ?? 0) + 1);
    return list.map((one) => ((count.get(shown(one.option)) ?? 0) < 2 ? one
      : { ...one, option: { ...one.option, detail: [one.option.detail, more(one)].filter(Boolean).join(' · ') } }));
  };
  return add(add(chats, ({ day }) => day), ({ option }) => option.value.slice(-6)).map(({ option }) => option);
}

async function chatOptions(read: ReadCaller, account: string, current: Chat): Promise<FormOption[]> {
  const rows = await rowsOf(read, 'line_list_chats', { limit: CHATS_OFFERED, ...(account ? { account } : {}) }, (value) => value);
  const takes = new Set(['personal', 'official', 'group', 'self', 'open']);
  const own = rows.find((row) => str(row.chat_id) === current.id);
  const others = new Map(rows
    .filter((row) => takes.has(str(row.type)) && row.hidden !== true && str(row.chat_id) !== '' && str(row.chat_id) !== current.id)
    .map((row) => [str(row.chat_id), row]));
  const option = (id: string, name: string, type: string, row?: Record<string, unknown>): { option: FormOption; day: string } => {
    const detail = kindOf(type, row?.member_count);
    return { option: { value: id, label: escapeText(name || id), ...(detail ? { detail } : {}) }, day: str(row?.last_message_at).slice(0, 10) };
  };
  return tellApart([
    option(current.id, current.name, current.type, own),
    ...[...others].map(([id, row]) => option(id, str(row.name), str(row.type), row)),
  ]);
}

async function fileField(args: Args, caller: ToolCaller): Promise<(FormField & { type: 'files' }) | null> {
  const found = await outgoingFiles(fileList(args), caller);
  if (found.length === 0) return null;
  const refused = found.find((file) => file.refused);
  const ids = formFileIds(fileList(args));
  return {
    key: 'files', type: 'files', editable: true,
    value: found.map(({ name, size, modified }, at): FormFile => ({ id: ids[at], name: escapeText(name), ...(size === undefined ? {} : { size }), ...(modified === undefined ? {} : { modified }) })),
    ...(refused ? { hint: { key: 'agent.confirm.form.message.fileGone', vars: { name: escapeText(refused.name) } } } : {}),
  };
}

function unseenHint(text: string): FormText | undefined {
  const codes = new Set([...text].filter((ch) => ch !== '\n' && ch !== '\t' && escapeText(ch) !== ch).map((ch) => `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`));
  return codes.size > 0 ? { key: 'agent.confirm.form.message.unseen', vars: { codes: [...codes].join(', ') } } : undefined;
}

export async function composeLineSend(proposed: Args, { read, caller }: FormContext): Promise<ActionForm | null> {
  const { args: tried, checked } = await withHeldMentions(proposed, read);
  const known = checked.ok ? checked : await checkChat(tried, read);
  const args = checked.ok || !known.ok ? tried : without(tried, 'mention', 'mention_all');
  shownFor.set(proposed, { args, from: known.ok ? known.from : '', tags: checked.ok ? checked.tags : [] });
  const tagged = mentionList(args).length > 0 || args.mention_all === true;
  const lostTags = args !== proposed;
  const chat: Chat = known.ok ? known.chat : { id: str(args.to), name: '', type: '' };
  const account = known.ok ? known.account : str(args.account);
  const files = await fileField(args, caller);
  const [accounts, chats] = await Promise.all([accountOptions(read, account), chatOptions(read, account, chat)]);
  const wrong = checked.ok ? null : problem(!known.ok && known.code ? known.code : checked.code, args);
  const text = checked.ok ? checked.text : str(args.message);

  const toHint = (): FormText | undefined => {
    if (wrong && wrong.field !== 'text' && wrong.field !== 'files') return wrong.text;
    if (!chat.name || chat.name === chat.id) return { key: 'agent.confirm.form.message.unknownChat', vars: { id: escapeText(chat.id) } };
    return str(args.reply_to) || tagged ? { key: 'agent.confirm.form.message.chatClears' } : undefined;
  };
  const textHint = (): FormText | undefined => {
    if (wrong?.field === 'text') return wrong.text;
    if (checked.ok && checked.duplicate) return { key: 'agent.confirm.form.message.duplicate' };
    if (lostTags) return { key: 'agent.confirm.form.message.tagDropped' };
    return unseenHint(text) ?? (tagged ? { key: 'agent.confirm.form.message.tagNeedsWord' } : undefined);
  };
  const hinted = (hint: FormText | undefined): { hint?: FormText } => (hint ? { hint } : {});
  const held = accounts.some((option) => option.value === account) ? account : '';
  return {
    surface: 'message',
    rev: 0,
    fields: [
      { key: 'to', type: 'choice', value: chat.id, options: chats, editable: true, required: true, live: true, ...hinted(toHint()) },
      ...(accounts.length > 0 ? [{ key: 'account', type: 'choice' as const, value: held, options: accounts, editable: true, required: true, live: true }] : []),
      { key: 'text', type: 'multiline', value: text, max: TEXT_MAX, editable: true, ...(files ? {} : { required: true }), ...hinted(textHint()) },
      ...(files ? [{ ...files, ...(files.hint || wrong?.field !== 'files' ? {} : { hint: wrong.text }) }] : []),
    ],
    notices: notices(args, account, known.ok ? known.seen : seenIn(args, '')),
  };
}

function fieldOf<T extends FormField['type']>(form: ActionForm, key: string, type: T): (FormField & { type: T }) | undefined {
  return form.fields.find((field): field is FormField & { type: T } => field.key === key && field.type === type);
}

async function keptFiles(args: Args, kept: readonly string[], shown: readonly FormFile[], caller: ToolCaller): Promise<{ paths: string[]; facts: ApprovedSend['files'] } | { errors: Record<string, FormText> }> {
  const all = fileList(args);
  const ids = formFileIds(all);
  const paths = kept.map((id) => all[ids.indexOf(id)]);
  const now = await outgoingFiles(paths, caller);
  for (const [at, file] of now.entries()) {
    const then = shown.find((one) => one.id === kept[at]);
    const vars = { name: escapeText(file.name) };
    if (file.refused) return { errors: { files: { key: 'agent.confirm.form.message.fileGone', vars } } };
    if (then?.size !== file.size || then?.modified !== file.modified) return { errors: { files: { key: 'agent.confirm.form.message.fileChanged', vars } } };
  }
  return { paths, facts: now.map(({ size, modified }) => ({ size, modified })) };
}

function movedTo(next: Args, from: Args, shown: Omit<LeftBehind, 'own'>, chosen: Omit<LeftBehind, 'own'>): Args {
  const bare = without(next, ...CHATS_OWN);
  const left = leftBehind.get(from) ?? { ...shown, own: Object.fromEntries(Object.entries(next).filter(([key]) => CHATS_OWN.includes(key))) };
  if (left.to === chosen.to && left.account === chosen.account) {
    return { ...bare, ...(left.text === chosen.text ? left.own : without(left.own, 'allow_duplicate')) };
  }
  leftBehind.set(bare, left);
  return bare;
}

export async function applyLineSendEdits(proposed: Args, edits: FormEdits, form: ActionForm, { read, caller }: FormContext): Promise<EditedCall> {
  const shown = shownFor.get(proposed);
  if (!shown) return { errors: { '': { key: 'agent.confirm.form.message.chatChanged' } } };
  const { args } = shown;
  const to = fieldOf(form, 'to', 'choice');
  const text = str(edits.text);
  const account = str(edits.account);
  const shownAccount = fieldOf(form, 'account', 'choice')?.value ?? '';
  const otherAccount = account !== shownAccount;
  const otherChat = edits.to !== to?.value;

  const files = await keptFiles(args, Array.isArray(edits.files) ? edits.files : [], fieldOf(form, 'files', 'files')?.value ?? [], caller);
  if ('errors' in files) return files;
  if (isGoBlank(text) && files.paths.length === 0) return { errors: { text: { key: 'agent.confirm.form.message.nothingToSend' } } };

  let next: Args = {
    ...without(args, 'message', 'file', ...(files.paths.length > 0 ? [] : ['as_file', 'as_voice'])),
    to: edits.to,
    ...(account ? { account } : {}),
    ...(isGoBlank(text) ? {} : { message: text }),
    ...(files.paths.length > 0 ? { file: files.paths } : {}),
  };
  const shownText = fieldOf(form, 'text', 'multiline')?.value ?? '';
  const sameText = text === shownText;
  if (otherChat || (otherAccount && shownAccount)) {
    return { args: movedTo(next, proposed, { to: to?.value ?? '', account: shownAccount, text: shownText }, { to: str(edits.to), account, text }) };
  }
  if (!sameText) next = without(next, 'allow_duplicate');
  if (otherAccount) {
    const left = leftBehind.get(proposed);
    if (left) leftBehind.set(next, left);
    return { args: next };
  }

  const wrong = textProblem(text);
  if (wrong) return { errors: { text: wrong } };
  const { args: held, checked } = await withHeldMentions(next, read);
  if (!checked.ok) {
    const { field, text: why } = problem(checked.code, held);
    return { errors: { [field]: why } };
  }
  if (checked.duplicate) return { errors: { [files.paths.length > 0 ? '' : 'text']: { key: 'agent.confirm.form.message.duplicate' } } };
  const label = to?.options.find((option) => option.value === to.value)?.label;
  const sameTags = checked.tags.every((tag) => shown.tags.includes(tag)) && (!sameText || checked.tags.length === shown.tags.length);
  const same = checked.chat.id === edits.to && checked.from === shown.from && escapeText(checked.chat.name || checked.chat.id) === label
    && sameTags && noticed(notices(held, checked.account, checked.seen)) === noticed(form.notices);
  if (!same) return { errors: { '': { key: 'agent.confirm.form.message.chatChanged' } } };
  const facts: ApprovedSend = { to: checked.chat.id, from: checked.from, files: files.facts, tags: checked.tagged };
  return { args: checked.account ? { ...held, account: checked.account } : held, facts };
}

export async function lineSendStandsFor(args: Args, { ledger, read, caller }: FormContext): Promise<StandsFor> {
  const found = await foundAsShown(args, ledger, () => check(args, read));
  const files = await outgoingFiles(fileList(args), caller);
  const refused = files.find((file) => file.refused)?.refused;
  if (refused) throw new Error(refused);
  const facts: ApprovedSend = { to: found.chat.id, from: found.from, files: files.map(({ size, modified }) => ({ size, modified })), tags: found.tagged };
  return { id: JSON.stringify(facts), facts };
}
