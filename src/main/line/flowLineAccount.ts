import { FlowUserError } from '../flow/userError';
import { pcInUse } from '../../shared/lineAccountsConfig';
import { isLineError } from './errors';
import type { PcNow } from './lineAccounts';
import type { LineAccountInfo } from './lineAccountResolve';
import { shownAccountName } from './lineAccountShownName';

const PC = 'pc';

export interface FlowLineAccount {
  id: string;
  name: string;
  signedOut?: true;
  ended?: true;
  forPc?: true;
}

export function isPcAccount(arg: string | undefined): boolean {
  const value = (arg ?? '').trim();
  return value === '' || value.toLowerCase() === PC;
}

export async function flowLineAccount(
  arg: string | undefined,
  resolve: (name: string) => Promise<LineAccountInfo>,
  pcInUse: () => Promise<boolean>,
  pcNow: () => Promise<PcNow> = async () => ({ signedOut: false }),
): Promise<FlowLineAccount | null> {
  if (isPcAccount(arg)) {
    if (!(await pcInUse())) throw linePcOffStepError();
    return asPc(await pcNow());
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
  if (account.kind === 'pc') return asPc(await pcNow());
  return {
    id: account.id,
    name: shownAccountName(account),
    ...(account.signedOut ? { signedOut: true as const } : {}),
    ...(account.ended ? { ended: true as const } : {}),
  };
}

function asPc({ signedOut, login }: PcNow): FlowLineAccount | null {
  if (login) return { id: login.id, name: shownAccountName(login), forPc: true };
  if (!signedOut) return null;
  throw new FlowUserError('flow.error.linePcSignedOut', {}, 'LINE for PC is signed out, so it has no new messages and cannot send: sign in there, or sign the account in from Yobi (Settings, LINE connector)');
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

let toldSignedOut = false;

export async function appPcNow(): Promise<PcNow> {
  const { getSharedLineAccounts } = await import('./sharedService');
  const now = await getSharedLineAccounts().pcNow().catch((): PcNow => ({ signedOut: false }));
  const out = now.signedOut && !now.login;
  if (out && !toldSignedOut) await tellPcSignedOut();
  toldSignedOut = out;
  return now;
}

async function tellPcSignedOut(): Promise<void> {
  const [{ sendActionNeededNotification }, { getLangCache, t }] = await Promise.all([import('../helpers'), import('../i18n')]);
  const strings = getLangCache();
  sendActionNeededNotification(
    t(strings, 'line.pcSignedOut.title'),
    t(strings, 'line.pcSignedOut.body'),
    'warning',
    { id: 'open-connector-settings', label: t(strings, 'line.pcSignedOut.action') },
  );
}
