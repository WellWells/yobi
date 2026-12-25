import type { ActionForm, FormEdits } from '../../../../shared/actionForm';
import { parseAddressList } from '../../../../shared/mailAddress';
import type { Args, EditedCall, FormContext, ToolCaller } from '../toolContracts';
import { str } from './mailFacts';
import { mailForm, mailValues, outgoingFiles, refusedFile, suggestionsFrom } from './mailForm';
import { actingIdentity, identities, identityLabel, TB_MESSAGE } from './thunderbirdFacts';

function filePaths(args: Args): string[] | null {
  const given = args.attachments ?? [];
  return Array.isArray(given) && given.every((one) => typeof one === 'string') ? given as string[] : null;
}

function isEmptyList(value: unknown): boolean {
  return value === undefined || value === null || (Array.isArray(value) && value.length === 0);
}

export async function composeThunderbirdMail(args: Args, { ledger, caller }: FormContext): Promise<ActionForm | null> {
  const paths = filePaths(args);
  const sender = actingIdentity('sendMail', args, ledger);
  if (args.skipReview !== true || args.isHtml === true || !isEmptyList(args.headers) || !isEmptyList(args.inlineImages) || !paths || !sender) return null;
  const seen = ledger.facts(TB_MESSAGE).flatMap(({ fields }) => [fields.author, fields.recipients, fields.cc]).filter(Boolean);
  const senders = new Map(identities(ledger).map((identity) => [identity.email, identityLabel(identity)]));
  return mailForm({
    from: sender.email,
    senders: [...senders].map(([value, label]) => ({ value, label })),
    to: str(args.to), cc: str(args.cc), bcc: str(args.bcc), subject: str(args.subject), body: str(args.body),
    files: await outgoingFiles(paths, caller),
    suggestions: suggestionsFrom(seen),
    notices: args.includeSignature === false ? [] : [{ key: 'settings', value: '', valueKey: 'agent.confirm.form.mail.signatureAdded' }],
  });
}

export async function applyThunderbirdEdits(args: Args, edits: FormEdits, form: ActionForm, { caller }: FormContext): Promise<EditedCall> {
  const read = mailValues(edits, form, await outgoingFiles(filePaths(args) ?? [], caller));
  if ('errors' in read) return read;
  const { from, to, cc, bcc, subject, body, files } = read.values;
  const before = form.fields.find((field) => field.key === 'from')?.value;
  return {
    args: {
      from, to, subject, body, skipReview: true,
      ...(cc ? { cc } : {}),
      ...(bcc ? { bcc } : {}),
      ...(files.length > 0 ? { attachments: files } : {}),
      ...(typeof args.isHtml === 'boolean' ? { isHtml: args.isHtml } : {}),
      ...(typeof args.includeSignature === 'boolean' ? { includeSignature: args.includeSignature } : {}),
    },
    typed: from === before ? read.typed : [...read.typed, from],
  };
}

export async function precheckThunderbirdMail(args: Args, caller: ToolCaller): Promise<string | null> {
  for (const field of args.skipReview === true ? ['to', 'cc', 'bcc'] : []) {
    const { bad } = parseAddressList(str(args[field]));
    if (bad.length > 0) return `"${field}" holds something that is not a mail address: ${bad.map((one) => `"${one}"`).join(', ')}`;
  }
  const given = Array.isArray(args.attachments) ? args.attachments : [];
  return refusedFile(given.filter((one): one is string => typeof one === 'string'), caller);
}
