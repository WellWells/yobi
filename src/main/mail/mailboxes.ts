import type { MailBackend, MailFolder, OpenFolder, RawMessage, SpecialUse } from './mailBackend';
import type { ComposedMail, OutgoingMail } from './mailCompose';
import { decodeMailId, encodeMailId, LEGACY_MAIL_ACCOUNT_ID, MailIdError, qualifyMailId, splitMailId, type MailRef } from './mailIds';
import type { AddressLike, ParsedAttachmentLike, ParsedMailLike } from './mailMessage';

export type MailAccountProblem = 'noAccount' | 'sendOnly' | 'unknownAccount';

export class MailToolError extends Error {
  constructor(message: string, readonly reason?: MailAccountProblem) {
    super(message);
    this.name = 'MailToolError';
  }
}

export interface ParsedMail extends ParsedMailLike {
  messageId?: string;
  references?: string | string[];
  replyTo?: readonly AddressLike[];
  attachments?: readonly (ParsedAttachmentLike & { content?: Buffer })[];
}

export interface MailAccountRef {
  id: string;
  address: string;
  canRead: boolean;
  serverFilesSent?: boolean;
}

export interface MailServiceDeps {
  accounts: () => MailAccountRef[];
  backend: (accountId: string) => Promise<MailBackend>;
  compose: (mail: OutgoingMail) => Promise<ComposedMail>;
  send: (accountId: string, mail: OutgoingMail, signal?: AbortSignal) => Promise<void>;
  parse: (raw: Buffer) => Promise<ParsedMail>;
  saveFile: (name: string, content: Buffer) => Promise<string>;
  now: () => Date;
  wait: (ms: number) => Promise<void>;
}

export const ROLE_ALIASES: Readonly<Record<string, SpecialUse>> = {
  sent: '\\Sent', drafts: '\\Drafts', draft: '\\Drafts', trash: '\\Trash', bin: '\\Trash', junk: '\\Junk', spam: '\\Junk',
  archive: '\\Archive', all: '\\All', 'all mail': '\\All', starred: '\\Flagged', flagged: '\\Flagged',
};

export const ROLE_NAMES: Readonly<Record<SpecialUse, string>> = {
  '\\Inbox': 'inbox', '\\All': 'all', '\\Archive': 'archive', '\\Drafts': 'drafts', '\\Flagged': 'starred',
  '\\Junk': 'spam', '\\Sent': 'sent', '\\Trash': 'trash',
};

export function findFolder(folders: readonly MailFolder[], wanted: string): MailFolder | undefined {
  const key = wanted.trim().toLowerCase();
  if (!key) return undefined;
  if (key === 'inbox') return folders.find((f) => f.path.toUpperCase() === 'INBOX') ?? folders.find((f) => f.specialUse === '\\Inbox');
  const exact = folders.find((f) => f.path === wanted.trim());
  if (exact) return exact;
  const role = ROLE_ALIASES[key];
  if (role) {
    const special = folders.find((f) => f.specialUse === role);
    if (special) return special;
  }
  return folders.find((f) => f.path.toLowerCase() === key || f.name.toLowerCase() === key);
}

function folderList(folders: readonly MailFolder[]): string {
  return folders.slice(0, 30).map((f) => f.path).join(', ');
}

export function hasFlag(message: RawMessage, flag: string): boolean {
  return message.flags.some((f) => f.toLowerCase() === flag.toLowerCase());
}

export interface Mailbox {
  account: MailAccountRef;
  backend: MailBackend;
}

export async function folderFor(backend: MailBackend, wanted: string | undefined, fallback: SpecialUse | 'INBOX'): Promise<MailFolder> {
  const folders = await backend.folders(false);
  if (wanted?.trim()) {
    const found = findFolder(folders, wanted);
    if (!found) throw new MailToolError(`No folder "${wanted}". Folders: ${folderList(folders)}`);
    return found;
  }
  const found = fallback === 'INBOX' ? findFolder(folders, 'inbox') : folders.find((f) => f.specialUse === fallback);
  if (!found) {
    throw new MailToolError(`This mailbox has no ${fallback === 'INBOX' ? 'inbox' : ROLE_NAMES[fallback]} folder. Folders: ${folderList(folders)}`);
  }
  return found;
}

export function idOf(box: Mailbox, folder: OpenFolder, message: Pick<RawMessage, 'uid' | 'emailId'>): string {
  const ref: MailRef = box.backend.gmail && message.emailId
    ? { kind: 'gmail', emailId: message.emailId }
    : { kind: 'imap', folder: folder.path, uidValidity: folder.uidValidity, uid: message.uid };
  return qualifyMailId(box.account.id, encodeMailId(ref));
}

export function createMailboxes(deps: MailServiceDeps) {
  function accountList(): string {
    return deps.accounts().map((account) => account.address).join(', ') || 'none';
  }

  function accountNamed(ref: string | undefined): MailAccountRef {
    const accounts = deps.accounts();
    const key = (ref ?? '').trim().toLowerCase();
    if (!key) {
      if (accounts.length === 0) throw new MailToolError('No mail account is set up. The user adds one in Settings › Connectors › Mail.', 'noAccount');
      return accounts[0];
    }
    const found = accounts.find((account) => account.id === key || account.address.toLowerCase() === key);
    if (!found) throw new MailToolError(`No mail account "${ref}". Accounts: ${accountList()}`, 'unknownAccount');
    return found;
  }

  async function open(account: MailAccountRef): Promise<Mailbox> {
    if (!account.canRead) throw new MailToolError(`${account.address} can only send (no incoming server), so its mail cannot be read`, 'sendOnly');
    return { account, backend: await deps.backend(account.id) };
  }

  function ownerOf(id: string): { account: MailAccountRef; messageId: string } {
    const { accountId, messageId } = splitMailId(id);
    const accounts = deps.accounts();
    if (!accountId) {
      const owner = accounts.find((entry) => entry.id === LEGACY_MAIL_ACCOUNT_ID) ?? (accounts.length === 1 ? accounts[0] : undefined);
      if (!owner) {
        if (accounts.length === 0) accountNamed('');
        throw new MailIdError(`"${id}" does not say which mailbox it is from; search again and use an id from its results`);
      }
      return { account: owner, messageId };
    }
    const account = accounts.find((entry) => entry.id === accountId);
    if (!account) throw new MailIdError(`Message id "${id}" belongs to a mail account that is no longer set up; search again`);
    return { account, messageId };
  }

  async function mailboxOf(id: string): Promise<{ box: Mailbox; messageId: string }> {
    const { account, messageId } = ownerOf(id);
    return { box: await open(account), messageId };
  }

  async function withMessage<T>(id: string, work: (box: Mailbox, folder: OpenFolder, uid: number) => Promise<T>): Promise<T> {
    const { box, messageId } = await mailboxOf(id);
    const ref = decodeMailId(messageId);
    if (ref.kind === 'imap') {
      return box.backend.withFolder(ref.folder, async (folder) => {
        if (folder.uidValidity !== ref.uidValidity) {
          throw new MailIdError(`Message id "${id}" is out of date (the folder was rebuilt); search again`);
        }
        if (!(await folder.search({ uid: String(ref.uid) })).includes(ref.uid)) {
          throw new MailIdError(`Message "${id}" is no longer in ${ref.folder} (moved or deleted); search again`);
        }
        return work(box, folder, ref.uid);
      });
    }
    const folders = await box.backend.folders(false);
    for (const role of ['\\All', '\\Trash', '\\Junk'] as const) {
      const holder = folders.find((f) => f.specialUse === role);
      if (!holder) continue;
      const result = await box.backend.withFolder(holder.path, async (folder) => {
        const [uid] = await folder.search({ emailId: ref.emailId });
        return uid === undefined ? null : { value: await work(box, folder, uid) };
      });
      if (result) return result.value;
    }
    throw new MailIdError(`Message "${id}" is gone (deleted or moved out of reach); search again`);
  }

  async function readParsed(id: string): Promise<{ box: Mailbox; parsed: ParsedMail }> {
    const found = await withMessage(id, async (box, folder, uid) => ({ box, raw: await folder.source(uid) }));
    if (!found.raw) throw new MailIdError(`Message "${id}" is gone; search again`);
    return { box: found.box, parsed: await deps.parse(found.raw) };
  }

  return { accountList, accountNamed, open, ownerOf, mailboxOf, withMessage, readParsed };
}

export type Mailboxes = ReturnType<typeof createMailboxes>;
