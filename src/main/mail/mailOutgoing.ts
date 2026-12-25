import { formatAddress as formatMailAddress, isMailAddress, parseAddressList } from '../../shared/mailAddress';
import { loadFiles, type ApprovedMail } from './approvedMail';
import type { OpenFolder, RawMessage } from './mailBackend';
import type { OutgoingMail, ReplyContext } from './mailCompose';
import { encodeMailId, qualifyMailId } from './mailIds';
import { formatAddresses, replySubject } from './mailMessage';
import { folderFor, hasFlag, idOf, MailToolError, type MailAccountRef, type Mailbox, type Mailboxes, type MailServiceDeps } from './mailboxes';

export const SENT_COPY_WAIT_MS = 1_500;
export interface ComposeArgs {
  to?: string; cc?: string; bcc?: string; subject?: string; body?: string;
  reply_to?: string; attachments?: readonly string[];
  from?: string;
}
export interface SendArgs extends ComposeArgs { draft_id?: string }
export interface SendOptions { signal?: AbortSignal; approved?: ApprovedMail }

function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

function recipients(field: string, text: string | undefined): string {
  const { addresses, bad } = parseAddressList(text ?? '');
  if (bad.length > 0) throw new MailToolError(`"${field}" holds something that is not a mail address: ${bad.map((one) => `"${one}"`).join(', ')}`);
  return addresses.map(formatMailAddress).join(', ');
}

interface OriginalMail {
  reply: ReplyContext;
  answerTo: string;
  from: string;
  date?: Date;
}

const ORIGINALS_KEPT = 20;

export interface PreparedMail {
  from: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  attachments: string[];
  answers?: { from: string; subject: string; date?: Date };
  draft?: { subject: string; account: string };
}

export function createMailOutgoing(deps: MailServiceDeps, { ownerOf, accountNamed, open, withMessage, readParsed }: Mailboxes) {
  const originals = new Map<string, OriginalMail>();

  async function originalOf(id: string): Promise<{ account: MailAccountRef; original: OriginalMail }> {
    const { account, messageId } = ownerOf(id);
    const key = `${account.address}~${messageId}`;
    const known = originals.get(key);
    if (known) return { account, original: known };
    const { parsed } = await readParsed(id);
    const answerTo = parsed.replyTo && parsed.replyTo.length > 0 ? parsed.replyTo : parsed.from;
    const original: OriginalMail = {
      reply: { messageId: parsed.messageId, references: parsed.references, subject: parsed.subject },
      answerTo: formatAddresses(answerTo?.filter((entry) => isMailAddress((entry.address ?? '').trim()))),
      from: formatAddresses(parsed.from),
      ...(parsed.date ? { date: parsed.date } : {}),
    };
    if (originals.size >= ORIGINALS_KEPT) originals.delete(originals.keys().next().value!);
    originals.set(key, original);
    return { account, original };
  }

  async function outgoing(args: ComposeArgs): Promise<{ sender: MailAccountRef; mail: OutgoingMail; original?: OriginalMail }> {
    const answered = args.reply_to?.trim() ? await originalOf(args.reply_to) : undefined;
    const original = answered?.original;
    const sender = args.from?.trim() ? accountNamed(args.from) : (answered?.account ?? accountNamed(''));
    const to = recipients('to', args.to) || (original?.answerTo ?? '');
    if (!to) throw new MailToolError('Say who the mail is to ("to")');
    const subject = oneLine(args.subject ?? '') || (original ? replySubject(oneLine(original.reply.subject ?? '')) : '');
    if (!subject) throw new MailToolError('Give the mail a subject');
    const cc = recipients('cc', args.cc);
    const bcc = recipients('bcc', args.bcc);
    return {
      sender,
      ...(original ? { original } : {}),
      mail: {
        from: sender.address,
        to,
        subject,
        body: args.body ?? '',
        ...(cc ? { cc } : {}),
        ...(bcc ? { bcc } : {}),
        ...(args.attachments && args.attachments.length > 0 ? { attachments: args.attachments.map((path) => ({ path })) } : {}),
        ...(original ? { replyTo: original.reply } : {}),
      },
    };
  }

  async function prepare(args: SendArgs): Promise<PreparedMail> {
    const { sender, mail, original } = await outgoing(args);
    const draftId = args.draft_id?.trim();
    const draft = draftId ? await withMessage(draftId, async (box, folder, uid) => {
      const found = await draftAt(box, folder, uid);
      if (!found) throw new MailToolError(`"${draftId}" is not a draft; leave draft_id out`);
      return { subject: found.subject ?? '', account: box.account.address };
    }) : undefined;
    return {
      from: sender.address, to: mail.to, cc: mail.cc ?? '', bcc: mail.bcc ?? '', subject: mail.subject, body: mail.body,
      attachments: [...args.attachments ?? []],
      ...(original ? { answers: { from: original.from, subject: oneLine(original.reply.subject ?? ''), ...(original.date ? { date: original.date } : {}) } } : {}),
      ...(draft ? { draft } : {}),
    };
  }

  async function idByMessageId(box: Mailbox, folderPath: string, messageId: string): Promise<string | undefined> {
    return box.backend.withFolder(folderPath, async (folder) => {
      const [uid] = (await folder.search({ header: { 'message-id': messageId } })).sort((a, b) => b - a);
      if (uid === undefined) return undefined;
      const [message] = await folder.fetch([uid]);
      return message ? idOf(box, folder, message) : undefined;
    });
  }

  async function approvedMail(args: ComposeArgs, approved: ApprovedMail | undefined): Promise<{ sender: MailAccountRef; mail: OutgoingMail }> {
    const { sender, mail } = await outgoing(args);
    if (approved && approved.from !== sender.address) {
      throw new MailToolError(`The user approved this mail from ${approved.from}, not from ${sender.address}; nothing was sent`);
    }
    const files = await loadFiles(args.attachments ?? [], approved?.files);
    return { sender, mail: files.length > 0 ? { ...mail, attachments: files } : mail };
  }

  async function draft(args: ComposeArgs, { approved }: SendOptions = {}): Promise<Record<string, unknown>> {
    const { sender, mail } = await approvedMail(args, approved);
    const box = await open(sender);
    const drafts = await folderFor(box.backend, undefined, '\\Drafts');
    const composed = await deps.compose(mail);
    const appended = await box.backend.append(drafts.path, composed.raw, ['\\Draft', '\\Seen']);
    const id = !box.backend.gmail && appended.uid !== undefined && appended.uidValidity
      ? qualifyMailId(sender.id, encodeMailId({ kind: 'imap', folder: drafts.path, uidValidity: appended.uidValidity, uid: appended.uid }))
      : await idByMessageId(box, drafts.path, composed.messageId);
    return {
      saved: 'draft', ...(id ? { id } : {}), from: sender.address, folder: drafts.path,
      to: mail.to, ...(mail.cc ? { cc: mail.cc } : {}), subject: mail.subject, message_id: composed.messageId,
    };
  }

  async function draftAt(box: Mailbox, folder: OpenFolder, uid: number): Promise<RawMessage | undefined> {
    const drafts = await folderFor(box.backend, undefined, '\\Drafts');
    const [message] = await folder.fetch([uid]);
    return message && (folder.path === drafts.path || hasFlag(message, '\\Draft')) ? message : undefined;
  }

  async function trashDraft(id: string): Promise<void> {
    await withMessage(id, async (box, folder, uid) => {
      const trash = await folderFor(box.backend, undefined, '\\Trash');
      if (!await draftAt(box, folder, uid)) throw new MailToolError(`"${id}" is not a draft, so it was left where it is`);
      if (folder.path !== trash.path) await folder.move([uid], trash.path);
    });
  }

  async function send(args: SendArgs, { signal, approved }: SendOptions = {}): Promise<Record<string, unknown>> {
    const { sender, mail } = await approvedMail(args, approved);
    const composed = await deps.compose(mail);
    await deps.send(sender.id, { ...mail, messageId: composed.messageId }, signal);
    const notes: string[] = [];
    if (args.draft_id?.trim()) {
      try {
        await trashDraft(args.draft_id);
      } catch (err) {
        notes.push(`Sent, but the draft could not be removed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (sender.canRead && !sender.serverFilesSent) {
      try {
        const box = await open(sender);
        if (!box.backend.gmail) {
          const sent = (await box.backend.folders(false)).find((f) => f.specialUse === '\\Sent');
          if (sent) {
            await deps.wait(SENT_COPY_WAIT_MS);
            const filed = await idByMessageId(box, sent.path, composed.messageId).catch(() => undefined);
            if (!filed) await box.backend.append(sent.path, composed.raw, ['\\Seen']);
          }
        }
      } catch {
        notes.push('Sent, but no copy was saved in Sent');
      }
    }
    return {
      sent: true, from: sender.address, to: mail.to, ...(mail.cc ? { cc: mail.cc } : {}), subject: mail.subject, message_id: composed.messageId,
      ...(notes.length > 0 ? { note: notes.join(' ') } : {}),
    };
  }

  return { prepare, draft, send };
}
