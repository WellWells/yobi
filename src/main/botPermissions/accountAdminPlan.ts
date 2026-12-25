import {
  ALL_CONNECTORS_GRANT,
  CONNECTOR_GRANT_PREFIX,
  connectorGrant,
  isAdminGrantable,
  isBotGrant,
  isExplicitGrant,
  sortBotGrants,
} from '../../shared/botPermissions';
import type { BotApprovePairingResult, BotGrant } from '../../shared/botPermissions';
import {
  BUILTIN_CALENDAR_SERVER_ID, BUILTIN_CONNECTORS, BUILTIN_OFFICE_SERVER_ID, BUILTIN_PAGE_SERVER_ID, BUILTIN_PTT_SERVER_ID, BUILTIN_TRANSLATE_SERVER_ID,
  BUILTIN_TWCOMPANY_SERVER_ID, BUILTIN_TWLAW_SERVER_ID, BUILTIN_TWLIFE_SERVER_ID, BUILTIN_TWSTOCK_SERVER_ID, BUILTIN_YAHOO_REALTIME_SERVER_ID, BUILTIN_LYRICS_SERVER_ID, BUILTIN_MAPS_SERVER_ID, BUILTIN_YOBI_SERVER_ID, BUILTIN_YOUTUBE_SERVER_ID,
} from '../../shared/builtinConnectors';
import { siteConnectorServerId } from '../../shared/siteConnectors';
import { clipLine } from '../../shared/textBudget';

const LATER_CONNECTORS: readonly string[] = [BUILTIN_PTT_SERVER_ID, BUILTIN_CALENDAR_SERVER_ID, BUILTIN_TRANSLATE_SERVER_ID, BUILTIN_PAGE_SERVER_ID, BUILTIN_OFFICE_SERVER_ID];

const CONNECTORS_AFTER_MANAGE: readonly string[] = [BUILTIN_TWLAW_SERVER_ID];

const CONNECTORS_AFTER_ANALYZE: readonly string[] = [
  siteConnectorServerId('netflix'), siteConnectorServerId('zhihu'), BUILTIN_YAHOO_REALTIME_SERVER_ID, BUILTIN_LYRICS_SERVER_ID, BUILTIN_MAPS_SERVER_ID, BUILTIN_YOUTUBE_SERVER_ID,
  BUILTIN_TWSTOCK_SERVER_ID, BUILTIN_TWLIFE_SERVER_ID, BUILTIN_TWCOMPANY_SERVER_ID,
];

const NOT_CONNECTOR_GRANTS: readonly string[] = [BUILTIN_YOBI_SERVER_ID];

export const ACCOUNT_GRANT_CANDIDATES: readonly BotGrant[] = ([
  'agent', 'web', 'download', 'local', ALL_CONNECTORS_GRANT,
  ...BUILTIN_CONNECTORS
    .filter((connector) => ![...LATER_CONNECTORS, ...CONNECTORS_AFTER_MANAGE, ...CONNECTORS_AFTER_ANALYZE, ...NOT_CONNECTOR_GRANTS].includes(connector.id))
    .map((connector) => connectorGrant(connector.id)),
  'preview',
  ...LATER_CONNECTORS.map(connectorGrant),
  'manage',
  ...CONNECTORS_AFTER_MANAGE.map(connectorGrant),
  'analyze',
  ...CONNECTORS_AFTER_ANALYZE.map(connectorGrant),
] as BotGrant[]).filter((grant) => !isExplicitGrant(grant));

const DISPLAY_ORDER: readonly BotGrant[] = sortBotGrants(ACCOUNT_GRANT_CANDIDATES);

export const LISTED_PAIRED_MAX = 60;
export const LISTED_REQUESTS_MAX = 20;

const MAX_NAME_CHARS = 40;

export interface ManagedAccount {
  id: string;
  name: string;
  username?: string;
  state: 'requested' | 'paired' | 'blocked' | 'none';
  owner: boolean;
  ownerUnknown?: boolean;
  admin: boolean;
  grants: readonly BotGrant[];
  usedIn?: { group: string; count: number };
}

export type AccountAdminAction =
  | { op: 'list' }
  | { op: 'view' | 'approve' | 'block' | 'unblock' | 'admin' | 'unpairAsk' | 'unpair'; userId: string }
  | { op: 'toggle'; userId: string; index: number };

const OPS = {
  v: 'view', a: 'approve', b: 'block', u: 'unblock', m: 'admin', x: 'unpairAsk', y: 'unpair', t: 'toggle',
} as const;

export function accountActionPayload(action: AccountAdminAction): string {
  if (action.op === 'list') return 'l';
  const code = (Object.keys(OPS) as Array<keyof typeof OPS>).find((key) => OPS[key] === action.op);
  const base = `${code}:${action.userId}`;
  return action.op === 'toggle' ? `${base}:${action.index}` : base;
}

export function parseAccountActionPayload(
  payload: string,
  options: { userIdPattern: RegExp; adminGrant: boolean },
): AccountAdminAction | null {
  const [code, userId, index, ...rest] = payload.split(':');
  if (rest.length > 0) return null;
  if (code === 'l') return userId === undefined ? { op: 'list' } : null;
  if (!userId || !options.userIdPattern.test(userId)) return null;
  if (code === 't') {
    if (!index || !/^\d{1,2}$/.test(index)) return null;
    return { op: 'toggle', userId, index: Number(index) };
  }
  if (index !== undefined || !Object.hasOwn(OPS, code)) return null;
  const op = OPS[code as keyof typeof OPS] as Exclude<AccountAdminAction['op'], 'list' | 'toggle'>;
  return op === 'admin' && !options.adminGrant ? null : { op, userId };
}

export interface AccountActor {
  id: string;
  owner: boolean;
}

export function accountAuthority(actor: AccountActor, target: ManagedAccount): {
  answer: boolean;
  edit: boolean;
  toggleAdmin: boolean;
  readOnly: string;
} {
  if (target.state !== 'paired') return { answer: true, edit: false, toggleAdmin: false, readOnly: '' };
  let readOnly = '';
  if (target.owner) readOnly = 'telegram.users.card.ownerReadOnly';
  else if (target.ownerUnknown && !actor.owner) readOnly = 'telegram.users.card.ownerUnknown';
  else if (target.id === actor.id) readOnly = 'telegram.users.card.selfReadOnly';
  else if (target.admin && !actor.owner) readOnly = 'telegram.users.card.adminReadOnly';
  const edit = !readOnly;
  return { answer: false, edit, toggleAdmin: edit && actor.owner, readOnly };
}

export function mayToggleGrant(actor: AccountActor, grant: BotGrant): boolean {
  if (!ACCOUNT_GRANT_CANDIDATES.includes(grant) || !isBotGrant(grant)) return false;
  return actor.owner || isAdminGrantable(grant);
}

export function grantConnectorId(grant: BotGrant): string {
  return grant.startsWith(CONNECTOR_GRANT_PREFIX) && grant !== ALL_CONNECTORS_GRANT
    ? grant.slice(CONNECTOR_GRANT_PREFIX.length)
    : '';
}

export function visibleGrantToggles(
  actor: AccountActor,
  grants: readonly BotGrant[],
  isConnectorOn: (serverId: string) => boolean,
): Array<{ grant: BotGrant; index: number; on: boolean }> {
  const has = new Set(grants);
  return ACCOUNT_GRANT_CANDIDATES.flatMap((grant, index) => {
    if (!mayToggleGrant(actor, grant)) return [];
    const connector = grantConnectorId(grant);
    if (connector && !has.has(grant) && !isConnectorOn(connector)) return [];
    return [{ grant, index, on: has.has(grant) }];
  }).sort((a, b) => DISPLAY_ORDER.indexOf(a.grant) - DISPLAY_ORDER.indexOf(b.grant));
}

export function toggledGrants(grants: readonly BotGrant[], grant: BotGrant): BotGrant[] {
  if (grants.includes(grant)) {
    return sortBotGrants(grants.filter((g) => g !== grant && !(grant === 'download' && g === 'preview') && !(grant === 'agent' && g === 'manage')));
  }
  const added: BotGrant[] = grant === 'preview' ? ['download', 'preview'] : grant === 'manage' ? ['agent', 'manage'] : [grant];
  return sortBotGrants([...new Set<BotGrant>([...grants, ...added])]);
}

export function accountName(account: Pick<ManagedAccount, 'id' | 'name' | 'username'>): string {
  const name = account.name.trim() || (account.username ? `@${account.username}` : `ID ${account.id}`);
  return clipLine(name, MAX_NAME_CHARS);
}

export function accountListPlan(
  accounts: readonly ManagedAccount[],
  limits: { paired: number; requests: number } = { paired: LISTED_PAIRED_MAX, requests: LISTED_REQUESTS_MAX },
): { shown: ManagedAccount[]; morePaired: number; moreRequests: number } {
  const paired = accounts.filter((a) => a.state === 'paired');
  const requests = accounts.filter((a) => a.state === 'requested');
  return {
    shown: [...paired.slice(0, limits.paired), ...requests.slice(0, limits.requests)],
    morePaired: Math.max(0, paired.length - limits.paired),
    moreRequests: Math.max(0, requests.length - limits.requests),
  };
}

export interface AccountWrites {
  approve: (userId: string) => Promise<BotApprovePairingResult>;
  setBlocked: (userId: string, blocked: boolean) => Promise<boolean>;
  setGrants: (userId: string, grants: BotGrant[]) => boolean;
  unpair: (userId: string) => Promise<boolean>;
  isConnectorOn: (serverId: string) => boolean;
}

export interface AccountPressOutcome {
  toast?: string;
  alert?: boolean;
  view: 'card' | 'confirm' | 'list';
}

const APPROVE_REFUSALS: Readonly<Record<string, string>> = {
  blocked: 'telegram.users.toast.blocked',
  noRequest: 'telegram.users.toast.noRequest',
};

const refuse = (toast: string): AccountPressOutcome => ({ toast, alert: true, view: 'card' });

function grantRefusal(actor: AccountActor, target: ManagedAccount, grant: BotGrant, writes: AccountWrites): string {
  if (!mayToggleGrant(actor, grant)) return 'telegram.users.toast.notAllowed';
  const has = target.grants.includes(grant);
  if (grant === 'agent' && has && target.grants.includes('shell')) return 'telegram.users.toast.shellNeedsAgent';
  const connector = grantConnectorId(grant);
  if (connector && !has && !writes.isConnectorOn(connector)) return 'telegram.users.toast.connectorOff';
  return '';
}

export async function applyAccountPress(
  action: Exclude<AccountAdminAction, { op: 'list' }>,
  target: ManagedAccount,
  actor: AccountActor,
  writes: AccountWrites,
  log: (message: string) => void,
): Promise<AccountPressOutcome> {
  const rights = accountAuthority(actor, target);
  const by = `by ${actor.id}`;
  switch (action.op) {
    case 'view':
      return { view: 'card' };
    case 'approve': {
      if (target.state === 'paired') return { toast: 'telegram.users.toast.alreadyPaired', view: 'card' };
      const result = await writes.approve(target.id);
      if (!result.ok) return refuse(APPROVE_REFUSALS[result.reason] ?? 'telegram.users.toast.failed');
      log(`pairing request of ${target.id} approved ${by}`);
      return { toast: result.newlyPaired ? 'telegram.users.toast.approved' : 'telegram.users.toast.alreadyPaired', view: 'card' };
    }
    case 'block':
    case 'unblock': {
      if (target.state === 'paired') return refuse('telegram.users.toast.pairedNotBlocked');
      const blocked = action.op === 'block';
      if ((target.state === 'blocked') === blocked) return { view: 'card' };
      if (!(await writes.setBlocked(target.id, blocked))) return refuse('telegram.users.toast.failed');
      log(`user ${target.id} ${blocked ? 'blocked' : 'unblocked'} ${by}`);
      return { toast: blocked ? 'telegram.users.toast.blockedDone' : 'telegram.users.toast.unblocked', view: 'card' };
    }
    case 'toggle':
    case 'admin': {
      if (target.state !== 'paired') return refuse('telegram.users.toast.notPaired');
      if (!(action.op === 'admin' ? rights.toggleAdmin : rights.edit)) return refuse('telegram.users.toast.notAllowed');
      const grant: BotGrant | undefined = action.op === 'toggle' ? ACCOUNT_GRANT_CANDIDATES[action.index] : 'admin';
      if (!grant) return { view: 'card' };
      const refusal = action.op === 'toggle' ? grantRefusal(actor, target, grant, writes) : '';
      if (refusal) return refuse(refusal);
      if (!writes.setGrants(target.id, toggledGrants(target.grants, grant))) return refuse('telegram.users.toast.failed');
      log(`grant ${grant} of ${target.id} switched ${by}`);
      return { toast: 'telegram.users.toast.saved', view: 'card' };
    }
    case 'unpairAsk':
      if (target.state !== 'paired') return refuse('telegram.users.toast.notPaired');
      return rights.edit ? { view: 'confirm' } : refuse('telegram.users.toast.notAllowed');
    case 'unpair': {
      if (target.state !== 'paired') return { toast: 'telegram.users.toast.notPaired', view: 'list' };
      if (!rights.edit) return refuse('telegram.users.toast.notAllowed');
      if (!(await writes.unpair(target.id))) return refuse('telegram.users.toast.failed');
      log(`user ${target.id} unpaired ${by}`);
      return { toast: 'telegram.users.toast.unpaired', view: 'list' };
    }
  }
}

export async function accountActorOf(
  actorId: string,
  getAccount: (userId: string) => Promise<ManagedAccount | null>,
): Promise<AccountActor> {
  const self = await getAccount(actorId);
  return { id: actorId, owner: self?.state === 'paired' && self.owner };
}
