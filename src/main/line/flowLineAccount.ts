import { FlowUserError } from '../flow/userError';
import { pcInUse } from '../../shared/lineAccountsConfig';
import { isLineError } from './errors';
import type { LineAccountInfo } from './lineAccountResolve';
import { shownAccountName } from './lineAccountShownName';

const PC = 'pc';

export interface FlowLineAccount {
  id: string;
  name: string;
  signedOut?: true;
  ended?: true;
}

export function isPcAccount(arg: string | undefined): boolean {
  const value = (arg ?? '').trim();
  return value === '' || value.toLowerCase() === PC;
}

export async function flowLineAccount(
  arg: string | undefined,
  resolve: (name: string) => Promise<LineAccountInfo>,
  pcInUse: () => Promise<boolean>,
): Promise<FlowLineAccount | null> {
  if (isPcAccount(arg)) {
    if (!(await pcInUse())) throw linePcOffStepError();
    return null;
  }
  const name = (arg ?? '').trim();
  let account: LineAccountInfo;
  try {
    account = await resolve(name);
  } catch (err: unknown) {
    if (isLineError(err) && (err.code === 'ACCOUNT_NOT_FOUND' || err.code === 'ACCOUNT_AMBIGUOUS')) {
      throw new FlowUserError('flow.error.lineAccountNotFound', { name }, `No LINE account here is "${name}": pick the step's account again`);
    }
    throw err;
  }
  if (account.kind === 'pc') return null;
  return {
    id: account.id,
    name: shownAccountName(account),
    ...(account.signedOut ? { signedOut: true as const } : {}),
    ...(account.ended ? { ended: true as const } : {}),
  };
}

function linePcOffStepError(): FlowUserError {
  return new FlowUserError('flow.error.linePcOff', {}, 'LINE for PC is turned off in Settings: pick the LINE account this step uses');
}

export async function appLinePcInUse(): Promise<boolean> {
  return pcInUse((await import('../config')).config.lineAccounts);
}

export async function resolveAppLineAccount(name: string): Promise<LineAccountInfo> {
  const { getSharedLineAccounts } = await import('./sharedService');
  return getSharedLineAccounts().resolve(name);
}
