import type { SearchObject } from 'imapflow';
import type { OpenFolder, RawMessage } from './mailBackend';
import { countAttachments, toMailSummary, type MailSummary } from './mailMessage';
import { LOCAL_BODY_SCAN_MAX, LOCAL_SCAN_MAX, localSearch } from './mailLocalSearch';
import { parseMailQuery, splitNonAsciiTerms, toGmailRaw, toImapSearches } from './mailQuery';
import { folderFor, hasFlag, idOf, MailToolError, type MailAccountRef, type Mailbox, type Mailboxes, type MailServiceDeps } from './mailboxes';

export const SEARCH_LIMIT_DEFAULT = 50;
export const SEARCH_LIMIT_MAX = 50;
export const SEARCH_RESULT_MAX_CHARS = 14_000;

export function fitRows<T>(rows: readonly T[], maxChars: number): T[] {
  let used = 0;
  const kept: T[] = [];
  for (const row of rows) {
    used += JSON.stringify(row).length + 1;
    if (kept.length > 0 && used > maxChars) break;
    kept.push(row);
  }
  return kept;
}

export function mergeNewest<T extends { date: string }>(lists: readonly (readonly T[])[]): T[] {
  const heads = lists.map(() => 0);
  const merged: T[] = [];
  for (;;) {
    let best = -1;
    for (let i = 0; i < lists.length; i++) {
      const row = lists[i][heads[i]];
      if (row && (best < 0 || row.date.localeCompare(lists[best][heads[best]].date) > 0)) best = i;
    }
    if (best < 0) return merged;
    merged.push(lists[best][heads[best]++]);
  }
}

export const SKIP_SCAN_MAX = 2_000;

export interface SearchOptions {
  skip?: (id: string) => boolean;
  attachmentless?: { known: (id: string) => boolean; found: (id: string) => void };
}

export const ATTACHMENT_SCAN_MAX = 1_000;
export const ATTACHMENT_SCAN_CHUNK_MIN = 100;

export async function scanForAttachments(opened: OpenFolder, uids: readonly number[], limit: number, onNone?: (message: RawMessage) => void): Promise<{ found: RawMessage[]; scanned: number }> {
  const chunk = Math.max(limit * 5, ATTACHMENT_SCAN_CHUNK_MIN);
  const max = Math.max(ATTACHMENT_SCAN_MAX, chunk);
  const found: RawMessage[] = [];
  let scanned = 0;
  while (scanned < uids.length && scanned < max && found.length <= limit) {
    const batch = uids.slice(scanned, Math.min(scanned + chunk, max));
    scanned += batch.length;
    const fetched = (await opened.fetch(batch)).sort((a, b) => b.uid - a.uid);
    for (const message of fetched) {
      if (countAttachments(message.bodyStructure) > 0) found.push(message);
      else onNone?.(message);
    }
  }
  return { found, scanned };
}

export interface SearchArgs { query?: string; folder?: string; limit?: number; account?: string; offset?: number }

export interface MailSearchResult {
  total: number;
  messages: MailSummary[];
  folder?: string;
  failed?: { account: string; error: string }[];
  note?: string;
  offset?: number;
  truncated?: string;
}

export function intersectAll(lists: readonly (readonly number[])[]): number[] {
  if (lists.length === 0) return [];
  const [first, ...rest] = lists;
  const sets = rest.map((list) => new Set(list));
  return first.filter((uid) => sets.every((set) => set.has(uid)));
}

export function createMailSearch(deps: MailServiceDeps, { accountList, accountNamed, open }: Mailboxes) {
  async function unskipped(box: Mailbox, opened: OpenFolder, uids: readonly number[], skip: (id: string) => boolean): Promise<{ uids: number[]; checked: number }> {
    if (!box.backend.gmail) return { uids: uids.filter((uid) => !skip(idOf(box, opened, { uid }))), checked: uids.length };
    const window = uids.slice(0, SKIP_SCAN_MAX);
    const known = opened.emailIds ? await opened.emailIds(window) : await opened.fetch(window);
    const byUid = new Map(known.map((m) => [m.uid, m]));
    return {
      uids: window.filter((uid) => {
        const found = byUid.get(uid);
        return found !== undefined && !skip(idOf(box, opened, found));
      }),
      checked: window.length,
    };
  }

  async function searchOne(box: Mailbox, args: SearchArgs, limit: number, label: boolean, options: SearchOptions = {}): Promise<{ folder: string; total: number; atLeast?: boolean; messages: MailSummary[]; note?: string }> {
    const { backend } = box;
    const folder = await folderFor(backend, args.folder, backend.gmail ? '\\All' : 'INBOX');
    const query = (args.query ?? '').trim();
    let criteria: SearchObject[];
    let attachmentsOnly = false;
    let split: ReturnType<typeof splitNonAsciiTerms> | null = null;
    if (backend.gmail) {
      const raw = toGmailRaw(query);
      criteria = [raw ? { gmraw: raw } : { all: true }];
    } else {
      const parsed = parseMailQuery(query, deps.now());
      criteria = toImapSearches(parsed);
      attachmentsOnly = parsed.hasAttachment === true;
      split = splitNonAsciiTerms(parsed);
    }
    return backend.withFolder(folder.path, async (opened) => {
      const run = async (list: readonly SearchObject[]): Promise<number[]> => {
        const lists: number[][] = [];
        for (const criterion of list) lists.push(await opened.search(criterion));
        return intersectAll(lists).sort((a, b) => b - a);
      };
      let uids = await run(criteria);
      let note: string | undefined;
      if (uids.length === 0 && split?.local) {
        const pool = await run(toImapSearches(split.server));
        const candidates = (await opened.fetch(pool.slice(0, LOCAL_SCAN_MAX))).sort((a, b) => b.uid - a.uid);
        const found = await localSearch(candidates, split.local, async (uid) => {
          const raw = await opened.source(uid);
          return raw ? (await deps.parse(raw)).text ?? '' : '';
        });
        uids = found.uids;
        if (pool.length > LOCAL_SCAN_MAX || !found.complete) {
          note = `This mail server cannot search non-English text, so Yobi checked the newest messages itself (${LOCAL_SCAN_MAX} by sender, recipients and subject, ${LOCAL_BODY_SCAN_MAX} by body); older ones were not searched. Narrow the dates to search further back.`;
        }
      }
      let atLeast = false;
      const { skip, attachmentless } = options;
      if (skip) {
        const kept = await unskipped(box, opened, uids, skip);
        if (kept.checked < uids.length) {
          atLeast = true;
          const cut = `Only the newest ${kept.checked} matches were checked for mail not yet handed on; older ones were not. Narrow the dates to search further back.`;
          note = note ? `${note} ${cut}` : cut;
        }
        uids = kept.uids;
      }
      let messages: RawMessage[];
      let total = uids.length;
      if (attachmentsOnly) {
        const candidates = attachmentless ? uids.filter((uid) => !attachmentless.known(idOf(box, opened, { uid }))) : uids;
        const scan = await scanForAttachments(opened, candidates, limit, attachmentless ? (m) => attachmentless.found(idOf(box, opened, m)) : undefined);
        messages = scan.found.slice(0, limit);
        total = scan.found.length;
        if (scan.scanned < candidates.length) {
          atLeast = true;
          if (scan.found.length <= limit) {
            const cut = `Only the newest ${scan.scanned} messages were checked for an attachment; older ones were not. Narrow the dates to search further back.`;
            note = note ? `${note} ${cut}` : cut;
          }
        }
      } else {
        messages = (await opened.fetch(uids.slice(0, limit))).sort((a, b) => b.uid - a.uid);
      }
      const own = box.account.address.toLowerCase();
      return {
        folder: folder.path,
        total,
        ...(atLeast ? { atLeast } : {}),
        messages: messages.map((m) => {
          const summary = toMailSummary({
            id: idOf(box, opened, m), from: m.from, replyTo: m.replyTo, to: m.to, subject: m.subject, date: m.date,
            unread: !hasFlag(m, '\\Seen'), starred: hasFlag(m, '\\Flagged'),
            attachments: countAttachments(m.bodyStructure), labels: m.labels,
          });
          const toOnlySelf = (m.to ?? []).length === 1 && (m.to?.[0]?.address ?? '').toLowerCase() === own;
          if (toOnlySelf) delete summary.to;
          return { ...summary, ...(label ? { account: box.account.address } : {}) };
        }),
        ...(note ? { note } : {}),
      };
    });
  }

  async function search(args: SearchArgs, options: SearchOptions = {}): Promise<MailSearchResult> {
    const limit = Math.min(Math.max(Math.floor(args.limit ?? SEARCH_LIMIT_DEFAULT), 1), SEARCH_LIMIT_MAX);
    const offset = Math.max(Math.floor(args.offset ?? 0), 0);
    const take = offset + limit;
    let readable: MailAccountRef[];
    if (args.account?.trim()) readable = [accountNamed(args.account)];
    else {
      readable = deps.accounts().filter((account) => account.canRead);
      if (readable.length === 0) {
        if (deps.accounts().length === 0) {
          throw new MailToolError('No mail account is set up. The user adds one in Settings › Connectors › Mail.', 'noAccount');
        }
        throw new MailToolError(`No mail account here can read mail (${accountList()} can only send)`, 'sendOnly');
      }
    }
    const several = readable.length > 1;
    let total = 0;
    let atLeast = false;
    let folder: string | undefined;
    const lists: MailSummary[][] = [];
    const failed: { account: string; error: string }[] = [];
    const notes: string[] = [];
    for (const account of readable) {
      try {
        const result = await searchOne(await open(account), args, take, several, options);
        total += result.total;
        if (result.atLeast) atLeast = true;
        folder = result.folder;
        lists.push(result.messages);
        if (result.note) notes.push(several ? `${account.address}: ${result.note}` : result.note);
      } catch (err) {
        if (!several) throw err;
        failed.push({ account: account.address, error: err instanceof Error ? err.message : String(err) });
      }
    }
    if (several && failed.length === readable.length) {
      throw new MailToolError(`No mailbox could be searched: ${failed.map((f) => `${f.account}: ${f.error}`).join('; ')}`);
    }
    const messages = fitRows(mergeNewest(lists).slice(offset, take), SEARCH_RESULT_MAX_CHARS);
    const shownTo = offset + messages.length;
    const count = atLeast ? `at least ${total}` : String(total);
    return {
      ...(several ? {} : { folder }),
      total,
      ...(offset > 0 ? { offset } : {}),
      messages,
      ...(total > shownTo ? {
        truncated: `Only messages ${offset + 1}-${shownTo} of ${count} are listed, newest first; the rest were cut. Narrow the search (dates, sender) or call again with offset: ${shownTo} for the next ones. Do not describe all ${count} from this page alone.`,
      } : {}),
      ...(failed.length > 0 ? { failed } : {}),
      ...(notes.length > 0 ? { note: notes.join(' ') } : {}),
    };
  }

  return search;
}
