import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { LineAccountState } from '../line/lineHealth';
import { ToolError } from '../mcp/inProcessServer';
import { ALSO_NAMED } from '../mcp/schemaAliases';

export interface YobiLineAccount {
  id: string;
  name: string;
  kind: 'pc' | 'native';
  state: LineAccountState;
  newestMessageAt?: string;
  signsInAgain?: boolean;
  standIn?: string;
}

export interface YobiLineDeps {
  lineStates: () => Promise<YobiLineAccount[] | null>;
  syncLine: (id: string) => Promise<{ messages: number }>;
}

const WHERE = 'Settings › Connectors › LINE';

export const YOBI_LINE_TOOLS: Tool[] = [
  {
    name: 'yobi_line_status',
    description: 'Whether Yobi\'s LINE connector is signed in and up to date: each account\'s state, newest message and what the user can do about it.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { title: 'LINE status', readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
  },
  {
    name: 'yobi_line_sync',
    description: 'Catch up LINE accounts signed in from Yobi with LINE now. Never signs in: a signed-out account needs the user.',
    inputSchema: {
      type: 'object',
      properties: { account: { type: 'string', description: 'A name from yobi_line_status; leave out for every account signed in from Yobi', [ALSO_NAMED]: ['name', 'id'] } },
    },
    annotations: { title: 'Sync LINE', readOnlyHint: false, destructiveHint: false, openWorldHint: true, idempotentHint: true },
  },
];

const SAID: Readonly<Record<LineAccountState, string>> = {
  current: 'signed in and up to date',
  behind: 'signed in, but not receiving live: its data may be old',
  maybe_behind: 'open, but nothing new for hours: it may be signed out, or nobody wrote',
  not_running: 'LINE for PC is closed: its data stops when it was closed',
  signed_out: 'signed out: no new messages, and it cannot send',
  unreadable: 'its data could not be read',
};

function nextStep(account: YobiLineAccount, all: readonly YobiLineAccount[]): string | undefined {
  const pc = account.kind === 'pc';
  switch (account.state) {
    case 'current': return undefined;
    case 'behind': return 'yobi_line_sync catches it up';
    case 'maybe_behind': return 'the user can look whether LINE for PC is signed in';
    case 'not_running': return 'the user opens LINE for PC';
    case 'unreadable': return pc ? 'the user opens LINE for PC and signs in' : `the user looks at it in ${WHERE}`;
    case 'signed_out': {
      const standIn = all.find((a) => a.id === account.standIn);
      if (standIn) return `nothing: the same person is signed in as "${standIn.name}", which reads and sends in its place`;
      return pc
        ? `the user signs in again in LINE for PC, or signs the account in under ${WHERE} (LINE keeps one computer per person)`
        : `the user signs in again under ${WHERE}; nobody can do it for them`;
    }
  }
}

export async function lineStatus(deps: YobiLineDeps): Promise<unknown> {
  const accounts = await deps.lineStates();
  if (!accounts) return { connector: 'off', next_step: `the user turns it on in ${WHERE}` };
  if (accounts.length === 0) return { connector: 'on', accounts: [], next_step: `the user signs in to LINE for PC, or signs an account in under ${WHERE}` };
  return {
    connector: 'on',
    accounts: accounts.map((account) => {
      const step = nextStep(account, accounts);
      return {
        account: account.name,
        where: account.kind === 'pc' ? 'LINE for PC' : 'signed in from Yobi',
        state: account.state,
        meaning: SAID[account.state],
        ...(account.newestMessageAt ? { newest_message_at: account.newestMessageAt } : {}),
        ...(account.state === 'signed_out' && account.signsInAgain ? { signs_in_again_by_itself: true } : {}),
        ...(step ? { next_step: step } : {}),
      };
    }),
  };
}

export async function lineSync(deps: YobiLineDeps, args: Record<string, unknown>): Promise<unknown> {
  const all = await deps.lineStates();
  if (!all) throw new ToolError('not_ready', `The LINE connector is off; the user turns it on in ${WHERE}.`);
  const typed = typeof args.account === 'string' ? args.account.trim() : '';
  const picked = typed ? named(all, typed) : all.filter((a) => a.kind === 'native' && a.state !== 'signed_out');
  if (picked.length === 0) {
    throw new ToolError('needs_user', `No account signed in from Yobi can be synced. LINE for PC syncs itself while it is open and signed in; to use Yobi's own sign-in the user signs in under ${WHERE}.`);
  }
  const rows = [];
  for (const account of picked) {
    try {
      const { messages } = await deps.syncLine(account.id);
      rows.push({ account: account.name, result: 'synced', new_messages: messages });
    } catch (err) {
      rows.push({ account: account.name, result: 'not synced', reason: err instanceof Error ? err.message : String(err) });
    }
  }
  const left = typed ? [] : all.filter((a) => !picked.includes(a) && a.state !== 'current');
  return {
    accounts: rows,
    ...(left.length > 0 ? { not_synced: left.map((a) => ({ account: a.name, state: a.state, next_step: nextStep(a, all) })) } : {}),
  };
}

function named(all: readonly YobiLineAccount[], typed: string): YobiLineAccount[] {
  const lower = typed.toLowerCase();
  const hits = all.filter((a) => a.id === typed || a.name.toLowerCase() === lower);
  const logins = hits.filter((a) => a.kind === 'native');
  if (hits.length === 0) throw new ToolError('not_found', `No LINE account is named "${typed.slice(0, 80)}".`, { accounts: all.map((a) => a.name) });
  if (logins.length === 0) throw new ToolError('invalid_arguments', 'LINE for PC syncs itself while it is open and signed in; Yobi cannot sync it.');
  if (logins.length > 1) throw new ToolError('ambiguous', `${logins.length} accounts are named "${typed.slice(0, 80)}". Pass an id instead.`, { ids: logins.map((a) => a.id) });
  if (logins[0].state === 'signed_out') throw new ToolError('needs_user', `"${logins[0].name}" is signed out. The user signs in again under ${WHERE}; nobody can do it for them.`);
  return logins;
}
