import { isDiscardFolder, isDiscardLabel, namesDiscardFolder } from './mailDiscard';
import { listAttachments, toMailDetail, type MailDetail } from './mailMessage';
import { createMailboxes, findFolder, folderFor, MailToolError, ROLE_NAMES, type Mailbox, type MailServiceDeps } from './mailboxes';
import { createMailSearch } from './mailSearch';
import { createMailOutgoing } from './mailOutgoing';

export { MailToolError, ROLE_ALIASES, findFolder } from './mailboxes';
export type { MailAccountProblem, ParsedMail, MailAccountRef, MailServiceDeps } from './mailboxes';
export {
  SEARCH_LIMIT_DEFAULT, SEARCH_LIMIT_MAX, SEARCH_RESULT_MAX_CHARS, fitRows, mergeNewest, SKIP_SCAN_MAX,
  ATTACHMENT_SCAN_MAX, ATTACHMENT_SCAN_CHUNK_MIN, scanForAttachments, intersectAll,
} from './mailSearch';
export type { SearchOptions, SearchArgs, MailSearchResult } from './mailSearch';
export { SENT_COPY_WAIT_MS } from './mailOutgoing';
export type { ComposeArgs, SendArgs, SendOptions, PreparedMail } from './mailOutgoing';

export const UPDATE_IDS_MAX = 50;
export interface UpdateArgs {
  ids: readonly string[]; read?: boolean; starred?: boolean;
  add_labels?: readonly string[]; remove_labels?: readonly string[]; move_to?: string; archive?: boolean;
}

export function createMailService(deps: MailServiceDeps) {
  const boxes = createMailboxes(deps);
  const { accountNamed, open, mailboxOf, withMessage, readParsed } = boxes;
  const search = createMailSearch(deps, boxes);
  const { prepare, draft, send } = createMailOutgoing(deps, boxes);

  async function read(id: string): Promise<MailDetail & { account?: string }> {
    const { box, parsed } = await readParsed(id);
    const detail = toMailDetail(id, parsed);
    return deps.accounts().length > 1 ? { ...detail, account: box.account.address } : detail;
  }

  async function folders(account?: string): Promise<Record<string, unknown>> {
    const describe = async (box: Mailbox) => (await box.backend.folders(true)).map((f) => ({
      path: f.path,
      ...(f.specialUse ? { role: ROLE_NAMES[f.specialUse] } : f.path.toUpperCase() === 'INBOX' ? { role: 'inbox' } : {}),
      ...(f.unread !== undefined ? { unread: f.unread } : {}),
      ...(f.total !== undefined ? { total: f.total } : {}),
    }));
    const readable = deps.accounts().filter((entry) => entry.canRead);
    if (account?.trim() || readable.length <= 1) {
      return { folders: await describe(await open(account?.trim() ? accountNamed(account) : (readable[0] ?? accountNamed('')))) };
    }
    const accounts: Record<string, unknown>[] = [];
    for (const entry of readable) {
      try {
        accounts.push({ account: entry.address, folders: await describe(await open(entry)) });
      } catch (err) {
        accounts.push({ account: entry.address, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return { accounts };
  }

  async function saveAttachment(id: string, which: string | number | undefined): Promise<{ saved_to: string; name: string; size: number }> {
    const { parsed } = await readParsed(id);
    const named = listAttachments(parsed);
    if (named.length === 0) throw new MailToolError('This message has no attachments');
    const names = named.map((a) => a.name).join(', ');
    let pick = named.length === 1 && (which === undefined || which === '') ? named[0] : undefined;
    if (!pick && typeof which === 'number') pick = named.find((a) => a.index === which);
    if (!pick && typeof which === 'string' && which.trim()) {
      const key = which.trim().toLowerCase();
      pick = named.find((a) => a.name.toLowerCase() === key) ?? named.find((a) => a.name.toLowerCase().includes(key));
    }
    if (!pick) throw new MailToolError(`Say which attachment to save; this message has: ${names}`);
    const content = parsed.attachments?.[pick.index]?.content;
    if (!content) throw new MailToolError(`Attachment "${pick.name}" could not be read`);
    const savedTo = await deps.saveFile(pick.name, content);
    return { saved_to: savedTo, name: pick.name, size: content.length };
  }

  async function trashIds(ids: readonly string[]): Promise<{ trash: string[]; moved: number }> {
    const trashFolders = new Set<string>();
    let moved = 0;
    for (const id of ids) {
      await withMessage(id, async (box, folder, uid) => {
        const trash = await folderFor(box.backend, undefined, '\\Trash');
        trashFolders.add(trash.path);
        if (folder.path !== trash.path) await folder.move([uid], trash.path);
      });
      moved++;
    }
    return { trash: [...trashFolders], moved };
  }

  async function refuseUnnamedDiscard(args: UpdateArgs): Promise<void> {
    const wanted = args.move_to?.trim() ?? '';
    const labels = args.add_labels ?? [];
    if (!wanted && labels.length === 0) return;
    const checked = new Set<string>();
    for (const id of args.ids) {
      const { box } = await mailboxOf(id);
      if (checked.has(box.account.id)) continue;
      checked.add(box.account.id);
      const folders = await box.backend.folders(false);
      const target = wanted && !namesDiscardFolder(wanted) ? findFolder(folders, wanted) : undefined;
      if (target && isDiscardFolder(target)) {
        throw new MailToolError(target.specialUse === '\\Trash'
          ? `"${wanted}" is the trash folder: use mail_trash to move messages there`
          : `"${wanted}" is the spam folder: to move messages there, pass move_to "spam"`);
      }
      if (!box.backend.gmail) continue;
      const discardLabel = labels.find((label) => {
        const folder = findFolder(folders, label);
        return isDiscardLabel(label) || (folder !== undefined && isDiscardFolder(folder));
      });
      if (discardLabel) {
        throw new MailToolError(`The label "${discardLabel}" would put messages in the trash or spam: use mail_trash for the trash, or move_to "spam"`);
      }
    }
  }

  async function update(args: UpdateArgs): Promise<Record<string, unknown>> {
    if (args.ids.length === 0) throw new MailToolError('Give the ids of the messages to change');
    if (args.ids.length > UPDATE_IDS_MAX) throw new MailToolError(`At most ${UPDATE_IDS_MAX} messages per call`);
    const labels = [...(args.add_labels ?? []), ...(args.remove_labels ?? [])];
    const anything = args.read !== undefined || args.starred !== undefined || labels.length > 0 || Boolean(args.move_to?.trim()) || args.archive === true;
    if (!anything) throw new MailToolError('Say what to change: read, starred, add_labels, remove_labels, archive or move_to');
    await refuseUnnamedDiscard(args);
    const destinations = new Set<string>();
    for (const id of args.ids) {
      await withMessage(id, async (box, folder, uid) => {
        const { backend } = box;
        if (labels.length > 0 && !backend.gmail) throw new MailToolError('Labels exist only on Gmail; use move_to with a folder instead');
        const destination = args.move_to?.trim()
          ? await folderFor(backend, args.move_to, 'INBOX')
          : args.archive && !backend.gmail ? await folderFor(backend, undefined, '\\Archive') : undefined;
        if (args.read !== undefined) await (args.read ? folder.addFlags([uid], ['\\Seen']) : folder.removeFlags([uid], ['\\Seen']));
        if (args.starred !== undefined) await (args.starred ? folder.addFlags([uid], ['\\Flagged']) : folder.removeFlags([uid], ['\\Flagged']));
        if (args.add_labels?.length) await folder.addLabels([uid], args.add_labels);
        if (args.remove_labels?.length) await folder.removeLabels([uid], args.remove_labels);
        if (args.archive && backend.gmail) await folder.removeLabels([uid], ['\\Inbox']);
        if (destination) {
          destinations.add(destination.path);
          if (folder.path !== destination.path) await folder.move([uid], destination.path);
        }
      });
    }
    return { updated: args.ids.length, ...(destinations.size > 0 ? { folder: [...destinations].join(', ') } : {}) };
  }

  async function trash(ids: readonly string[]): Promise<Record<string, unknown>> {
    if (ids.length === 0) throw new MailToolError('Give the ids of the messages to move to the trash');
    if (ids.length > UPDATE_IDS_MAX) throw new MailToolError(`At most ${UPDATE_IDS_MAX} messages per call`);
    const result = await trashIds(ids);
    return { moved_to_trash: result.moved, folder: result.trash.join(', ') };
  }

  return { search, read, folders, saveAttachment, prepare, draft, send, update, trash };
}

export type MailService = ReturnType<typeof createMailService>;
