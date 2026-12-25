import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { ToolResultWithNotes } from '../mcp/inProcessServer';
import { isLineError } from './errors';
import type { LineAccountInfo } from './lineAccountResolve';
import type { LineAccountsLike } from './lineAccountRouter';
import { boolArg, invalid, limitArg, stringArg } from './lineArgs';
import { sameUserAs } from './lineSameUser';
import type { NativeFollowState, NativeSyncReply, NativeSyncRequest } from './nativeAccountsContract';
import { tsToIso } from './schema';
import { LINE_SCOPE_ALL } from '../../shared/lineAccountsConfig';

export interface LineAccountToolHost {
  list?(): Promise<LineAccountInfo[]>;
  scope?(): Promise<string>;
  setScope?(arg: string): Promise<string>;
  follows?(): Promise<NativeFollowState[]>;
  sync?(req: NativeSyncRequest): Promise<NativeSyncReply>;
  pcSignedOut?(): Promise<boolean>;
}

const ACCOUNT_ARG = 'its number, pc, id, email, label or name from line_accounts';

export const LINE_ACCOUNT_TOOLS: Tool[] = [
  {
    name: 'line_accounts',
    description: 'List the LINE accounts this connector can act as, with each one\'s label, name, sync state, and the scope. '
      + 'LINE for PC comes first when its data is on this computer, then the accounts signed in from Yobi. account is what the other tools take as account (so is a row\'s number, from 1). '
      + 'scope = the accounts a request covers when it names none: all (every account) or one; line_switch_account changes it. '
      + 'sync (accounts signed in from Yobi): running = following LINE live; ended = LINE ended the sign-in (sign in again in Settings); last_error = why the last try failed. '
      + 'signed_out = only its kept history can be read (pc: LINE for PC is open but signed out, so nothing new arrives there). same_as = the same LINE user as that row: LINE keeps one computer signed in per user, so use the one that is signed in; the other has nothing more.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'line_switch_account',
    description: 'Choose the LINE accounts later requests cover when they name none: one account, or all (the default). '
      + 'Saved until changed. A write still has to name its account when several are in scope.',
    inputSchema: {
      type: 'object',
      properties: { account: { type: 'string', description: `The account (${ACCOUNT_ARG}), or all` } },
      required: ['account'],
    },
  },
  {
    name: 'line_sync',
    description: 'Catch the LINE accounts signed in from Yobi up with LINE now; LINE for PC syncs itself while it runs. '
      + 'Without account, every such account in scope. Reads already catch up by themselves when an account is not followed live; '
      + 'use this after a long time offline, or with full to fetch everything again. Returns chats, contacts, messages, undecrypted (messages whose keys LINE could not give) and operations (changes applied).',
    inputSchema: {
      type: 'object',
      properties: {
        account: { type: 'string', description: `One account signed in from Yobi (${ACCOUNT_ARG})` },
        full: { type: 'boolean', description: 'Fetch everything again: profile, contacts, groups, chats and each chat\'s newest messages' },
        messages: { type: 'integer', description: 'How many of each chat\'s newest messages a first or full sync fetches (default: line-cli\'s)' },
      },
    },
  },
];

export const LINE_ACCOUNT_TOOL_NAMES: ReadonlySet<string> = new Set(LINE_ACCOUNT_TOOLS.map((tool) => tool.name));

type Host = LineAccountsLike & LineAccountToolHost;

function syncState(state: NativeFollowState | undefined, ended: boolean): Record<string, unknown> {
  return {
    running: state?.running === true,
    ...(state?.lastOkAt ? { last_ok_at: tsToIso(state.lastOkAt) } : {}),
    ...(state?.lastError ? { last_error: state.lastError } : {}),
    ...(state?.ended || ended ? { ended: true } : {}),
  };
}

function accountRow(a: LineAccountInfo, list: readonly LineAccountInfo[], follows: readonly NativeFollowState[], pcSignedOut: boolean): Record<string, unknown> {
  const same = sameUserAs(a, list);
  return {
    account: a.handle,
    ...(a.label ? { label: a.label } : {}),
    kind: a.kind,
    ...(a.name ? { name: a.name } : {}),
    ...(a.email ? { email: a.email } : {}),
    ...(a.signedOut || (a.kind === 'pc' && pcSignedOut) ? { signed_out: true } : {}),
    ...(same ? { same_as: same.handle } : {}),
    ...(a.kind === 'native' ? { sync: syncState(follows.find((f) => f.account === a.id), a.ended === true) } : {}),
  };
}

async function listOf(host: Host): Promise<LineAccountInfo[]> {
  return host.list ? host.list() : (await host.inScope()).accounts;
}

function scopeName(scope: string, list: readonly LineAccountInfo[]): string {
  if (scope === LINE_SCOPE_ALL) return LINE_SCOPE_ALL;
  return list.find((a) => a.id === scope)?.handle ?? scope;
}

async function listAccounts(host: Host): Promise<unknown> {
  const [list, scope, follows, pcSignedOut] = await Promise.all([listOf(host), host.scope?.() ?? LINE_SCOPE_ALL, host.follows?.() ?? [], host.pcSignedOut?.() ?? false]);
  return { scope: scopeName(scope, list), accounts: list.map((a) => accountRow(a, list, follows, pcSignedOut)) };
}

async function switchAccount(host: Host, args: Record<string, unknown>): Promise<unknown> {
  const arg = stringArg(args.account).trim();
  if (!arg) throw invalid('line_switch_account requires account: an account from line_accounts, or all');
  if (!host.setScope) {
    if (arg !== LINE_SCOPE_ALL) await host.inScope(arg);
    return { scope: LINE_SCOPE_ALL };
  }
  const scope = await host.setScope(arg);
  return { scope: scopeName(scope, await listOf(host)) };
}

async function syncAccounts(host: Host, args: Record<string, unknown>): Promise<unknown> {
  const named = stringArg(args.account).trim();
  const full = boolArg(args.full, 'full');
  const messages = limitArg(args.messages, 'messages');
  const { accounts } = await host.inScope(named || undefined);
  if (named && accounts[0]?.kind !== 'native') throw invalid('line_sync catches up accounts signed in from Yobi; LINE for PC syncs itself while it runs');
  if (named && accounts[0]?.signedOut) throw invalid(`${accounts[0].handle} is signed out: sign in again from the LINE connector in Settings`);
  const natives = accounts.filter((a) => a.kind === 'native' && !a.signedOut);
  if (natives.length === 0 || !host.sync) throw invalid('no account signed in from Yobi is in scope; LINE for PC syncs itself while it runs');
  const request = (a: LineAccountInfo): NativeSyncRequest => ({ account: a.id, ...(full ? { full: true } : {}), ...(messages > 0 ? { messages } : {}) });
  if (natives.length === 1) {
    const reply = await host.sync(request(natives[0]));
    return withNotes(reply.result ?? {}, [...(reply.notes ?? []), ...leftOut(accounts, natives)]);
  }
  const rows: unknown[] = [];
  const notes: string[] = [];
  for (const a of natives) {
    try {
      const reply = await host.sync(request(a));
      rows.push({ account: a.handle, ...reply.result });
      notes.push(...(reply.notes ?? []).map((note) => `${a.handle}: ${note}`));
    } catch (err) {
      rows.push({ account: a.handle, error: isLineError(err) ? err.code : 'ERROR', message: err instanceof Error ? err.message : String(err) });
    }
  }
  return withNotes(rows, [...notes, ...leftOut(accounts, natives)]);
}

function leftOut(accounts: readonly LineAccountInfo[], synced: readonly LineAccountInfo[]): string[] {
  const left = accounts.filter((a) => !synced.includes(a));
  if (left.length === 0) return [];
  return [
    `note: only ${synced.map((a) => a.handle).join(', ')} was synced`,
    ...left.map((a) => `note: not synced: ${a.handle} (${a.kind === 'pc'
      ? 'LINE for PC syncs itself, only while it is open and signed in; line_status says how old its data is'
      : 'signed out: the user signs in again under Settings, LINE connector'})`),
  ];
}

function withNotes(value: unknown, notes: readonly string[]): unknown {
  return notes.length > 0 ? new ToolResultWithNotes(value, notes) : value;
}

export async function callLineAccountTool(host: Host, name: string, args: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'line_accounts':
      return listAccounts(host);
    case 'line_switch_account':
      return switchAccount(host, args);
    case 'line_sync':
      return syncAccounts(host, args);
    default:
      throw invalid(`unknown LINE account tool: ${name}`);
  }
}
