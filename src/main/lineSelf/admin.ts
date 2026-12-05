import { t } from '../i18n';
import { CONNECTOR_GRANT_PREFIX } from '../../shared/botPermissions';
import type { BotGroupGrant } from '../../shared/botPermissions';
import { BUILTIN_CONNECTOR_TITLES } from '../../shared/builtinConnectors';
import { clipLine } from '../../shared/textBudget';
import { accountGrantLabel, accountListItemKey, accountListMoreLines } from '../botPermissions/accountAdminLabels';
import {
  accountActionPayload,
  accountActorOf,
  accountAuthority,
  accountListPlan,
  accountName,
  applyAccountPress,
  parseAccountActionPayload,
  visibleGrantToggles,
} from '../botPermissions/accountAdminPlan';
import type { AccountActor, AccountAdminAction, AccountWrites, ManagedAccount } from '../botPermissions/accountAdminPlan';
import { GROUP_GRANT_CANDIDATES, planGroupChange } from '../botPermissions/groupAdminPlan';
import type { ManagedGroup } from '../botPermissions/groupAdminPlan';
import { parseBotCommand } from '../botChat/commands';
import type { BotChatEvent } from '../botChat/types';
import { CHECKED, UNCHECKED } from '../line/flexParts';
import { isLineDirectChat } from './chats';

export interface LineSelfAdminSource extends AccountWrites {
  listAccounts: () => Promise<ManagedAccount[]>;
  getAccount: (userId: string) => Promise<ManagedAccount | null>;
  listGroups: () => Promise<ManagedGroup[]>;
  setGroupGrants: (chatId: string, grants: BotGroupGrant[]) => boolean;
}

export interface LineSelfAdminMessage {
  text: string;
  buttons: Array<{ label: string; line: string }>;
}

export interface LineSelfAdminDeps {
  source: () => LineSelfAdminSource | undefined;
  ownMid: () => string;
  isOwner?: (mid: string) => boolean;
  isFlowAdmin: (chatId: string, userId: string) => Promise<boolean>;
  getStrings: () => Record<string, string>;
  send: (event: BotChatEvent, message: LineSelfAdminMessage) => Promise<void>;
  reply: (event: BotChatEvent, text: string) => Promise<void>;
  onLog: (message: string) => void;
}

export interface LineSelfAdmin {
  users: (event: BotChatEvent) => Promise<void>;
  groups: (event: BotChatEvent) => Promise<void>;
  requestNotice: (user: { userId: string; displayName?: string }, group?: { title: string }, numbered?: boolean) => LineSelfAdminMessage;
}

export const LINE_SELF_OWNER_ONLY_COMMANDS: ReadonlySet<string> = new Set(['groups']);

const USER_ID = /^u[0-9a-f]{32}$/u;
const GROUP_PAYLOAD = /^(?:v:(c[0-9a-f]{32})|t:(c[0-9a-f]{32}):(\d{1,2}))$/u;

const LISTED = { paired: 20, requests: 10 } as const;
const LISTED_GROUPS = 30;
const MAX_NAME_CHARS = 30;

type Choices = LineSelfAdminMessage['buttons'];

const usersLine = (action: AccountAdminAction): string => `/users ${accountActionPayload(action)}`;
const joined = (...lines: Array<string | undefined>): string => lines.filter(Boolean).join('\n');
const groupName = (group: ManagedGroup): string => clipLine(group.title?.trim() || group.id, MAX_NAME_CHARS);

function groupGrantLabel(grant: BotGroupGrant, s: Record<string, string>): string {
  if (!grant.startsWith(CONNECTOR_GRANT_PREFIX)) return t(s, `telegram.groups.grant.${grant}`);
  const id = grant.slice(CONNECTOR_GRANT_PREFIX.length);
  const key = BUILTIN_CONNECTOR_TITLES[id];
  return key ? t(s, key) : id;
}

function accountList(accounts: readonly ManagedAccount[], s: Record<string, string>, notice?: string): LineSelfAdminMessage {
  if (accounts.length === 0) return { text: joined(notice, t(s, 'telegram.users.list.none')), buttons: [] };
  const plan = accountListPlan(accounts, LISTED);
  return {
    text: joined(notice, t(s, 'bot.lineSelf.admin.usersTitle'), ...accountListMoreLines(plan, s)),
    buttons: plan.shown.map((account) => ({
      label: t(s, accountListItemKey(account), { name: accountName(account) }),
      line: usersLine({ op: 'view', userId: account.id }),
    })),
  };
}

function pairedLines(account: ManagedAccount, actor: AccountActor, isConnectorOn: (id: string) => boolean, s: Record<string, string>): { lines: string[]; choices: Choices } {
  const rights = accountAuthority(actor, account);
  const lines: string[] = [];
  const choices: Choices = [];
  if (account.owner) lines.push(t(s, 'telegram.users.card.ownerMark'));
  else if (account.admin) lines.push(t(s, 'telegram.users.card.adminMark'));
  if (account.grants.includes('shell')) lines.push(t(s, 'telegram.users.card.shellReadOnly'));
  if (rights.readOnly) return { lines: [...lines, t(s, rights.readOnly)], choices };
  lines.push(t(s, 'bot.lineSelf.admin.toggleHint'));
  for (const toggle of visibleGrantToggles(actor, account.grants, isConnectorOn)) {
    choices.push({
      label: `${toggle.on ? CHECKED : UNCHECKED} ${accountGrantLabel(toggle.grant, s)}`,
      line: usersLine({ op: 'toggle', userId: account.id, index: toggle.index }),
    });
  }
  if (rights.toggleAdmin) {
    choices.push({ label: `${account.admin ? CHECKED : UNCHECKED} ${t(s, 'telegram.users.grant.admin')}`, line: usersLine({ op: 'admin', userId: account.id }) });
  }
  choices.push({ label: t(s, 'telegram.users.btn.unpair'), line: usersLine({ op: 'unpairAsk', userId: account.id }) });
  return { lines, choices };
}

function accountCard(account: ManagedAccount, actor: AccountActor, isConnectorOn: (id: string) => boolean, s: Record<string, string>, notice?: string): LineSelfAdminMessage {
  const lines = [notice, t(s, `telegram.users.card.${account.state}`, { name: accountName(account) }), `ID ${account.id}`];
  let choices: Choices = [];
  const choice = (key: string, action: AccountAdminAction): Choices[number] => ({ label: t(s, key), line: usersLine(action) });
  if (account.state === 'requested') {
    if (account.usedIn) lines.push(t(s, 'telegram.users.card.usedInGroup', { group: account.usedIn.group, count: String(account.usedIn.count) }));
    lines.push(t(s, 'line.users.card.checkIdentity'));
    choices = [choice('telegram.users.btn.approve', { op: 'approve', userId: account.id }), choice('telegram.users.btn.block', { op: 'block', userId: account.id })];
  } else if (account.state === 'blocked') {
    choices = [choice('telegram.users.btn.unblock', { op: 'unblock', userId: account.id })];
  } else if (account.state === 'paired') {
    const paired = pairedLines(account, actor, isConnectorOn, s);
    lines.push(...paired.lines);
    choices = paired.choices;
  }
  return { text: joined(...lines), buttons: [...choices, choice('telegram.users.btn.back', { op: 'list' })] };
}

function unpairConfirm(account: ManagedAccount, s: Record<string, string>): LineSelfAdminMessage {
  return {
    text: t(s, 'telegram.users.confirm.unpair', { name: accountName(account) }),
    buttons: [
      { label: t(s, 'telegram.users.btn.unpairConfirm'), line: usersLine({ op: 'unpair', userId: account.id }) },
      { label: t(s, 'telegram.users.btn.cancel'), line: usersLine({ op: 'view', userId: account.id }) },
    ],
  };
}

function groupList(groups: readonly ManagedGroup[], s: Record<string, string>, notice?: string): LineSelfAdminMessage {
  if (groups.length === 0) return { text: joined(notice, t(s, 'bot.lineSelf.admin.noGroups')), buttons: [] };
  const more = groups.length > LISTED_GROUPS ? t(s, 'line.groups.list.more', { count: String(groups.length - LISTED_GROUPS) }) : undefined;
  return {
    text: joined(notice, t(s, 'bot.lineSelf.admin.groupsTitle'), more),
    buttons: groups.slice(0, LISTED_GROUPS).map((group) => ({ label: groupName(group), line: `/groups v:${group.id}` })),
  };
}

function groupCard(group: ManagedGroup, isConnectorOn: (id: string) => boolean, s: Record<string, string>, notice?: string): LineSelfAdminMessage {
  const has = new Set(group.grants);
  const buttons: Choices = GROUP_GRANT_CANDIDATES.flatMap((grant, index) => {
    const connector = grant.startsWith(CONNECTOR_GRANT_PREFIX) ? grant.slice(CONNECTOR_GRANT_PREFIX.length) : '';
    if (connector && !has.has(grant) && !isConnectorOn(connector)) return [];
    return [{ label: `${has.has(grant) ? CHECKED : UNCHECKED} ${groupGrantLabel(grant, s)}`, line: `/groups t:${group.id}:${index}` }];
  });
  buttons.push({ label: t(s, 'telegram.groups.btn.back'), line: '/groups l' });
  return { text: joined(notice, t(s, 'bot.lineSelf.admin.groupCard', { name: groupName(group) }), t(s, 'bot.lineSelf.admin.groupHint')), buttons };
}

export function createLineSelfAdmin(deps: LineSelfAdminDeps): LineSelfAdmin {
  const { onLog } = deps;

  async function managing(event: BotChatEvent, command: 'users' | 'groups'): Promise<LineSelfAdminSource | null> {
    const s = deps.getStrings();
    const source = deps.source();
    const own = deps.ownMid();
    const admin = Boolean(source && own) && (await deps.isFlowAdmin(event.userId, event.userId).catch(() => false));
    if (!source || !admin) {
      onLog(`[lineSelf] /${command} refused for ${event.userId} — not an admin`);
      await deps.reply(event, t(s, 'bot.lineSelf.admin.notAllowed'));
      return null;
    }
    const owner = deps.isOwner ? deps.isOwner(event.userId) : event.userId === own;
    if (LINE_SELF_OWNER_ONLY_COMMANDS.has(command) && !owner) {
      onLog(`[lineSelf] /groups refused for ${event.userId} — the owner's alone`);
      await deps.reply(event, t(s, 'bot.lineSelf.admin.groupsOwnerOnly'));
      return null;
    }
    const ownChat = event.chatKind === 'user' && event.chatId === event.userId && (owner || isLineDirectChat(event.chatId));
    if (!ownChat) {
      onLog(`[lineSelf] /${command} refused for ${event.userId} in ${event.chatId} — others read that chat`);
      await deps.reply(event, t(s, owner ? 'bot.lineSelf.admin.ownGroupOnly' : 'bot.lineSelf.admin.adminChatOnly'));
      return null;
    }
    return source;
  }

  async function users(event: BotChatEvent): Promise<void> {
    const source = await managing(event, 'users');
    if (!source) return;
    const s = deps.getStrings();
    const argument = parseBotCommand(event.text)?.argument ?? '';
    const action = argument ? parseAccountActionPayload(argument, { userIdPattern: USER_ID, adminGrant: true }) : { op: 'list' as const };
    if (!action) onLog(`[lineSelf] /users from ${event.userId} with a choice no menu sends — the list instead`);
    if (!action || action.op === 'list') {
      await deps.send(event, accountList(await source.listAccounts(), s));
      return;
    }
    const target = await source.getAccount(action.userId);
    if (!target) {
      await deps.send(event, accountList(await source.listAccounts(), s, t(s, 'telegram.users.toast.gone')));
      return;
    }
    const actor = await accountActorOf(event.userId, source.getAccount);
    const outcome = await applyAccountPress(action, target, actor, source, (message) => onLog(`[lineSelf] ${message} from LINE`));
    const notice = outcome.toast ? t(s, outcome.toast) : undefined;
    if (outcome.view === 'list') {
      await deps.send(event, accountList(await source.listAccounts(), s, notice));
      return;
    }
    const fresh = (await source.getAccount(target.id)) ?? target;
    await deps.send(event, outcome.view === 'confirm' ? unpairConfirm(fresh, s) : accountCard(fresh, actor, source.isConnectorOn, s, notice));
  }

  async function groups(event: BotChatEvent): Promise<void> {
    const source = await managing(event, 'groups');
    if (!source) return;
    const s = deps.getStrings();
    const argument = parseBotCommand(event.text)?.argument ?? '';
    const listed = await source.listGroups();
    const match = GROUP_PAYLOAD.exec(argument);
    if (!match) {
      if (argument && argument !== 'l') onLog(`[lineSelf] /groups from ${event.userId} with a choice no menu sends — the list instead`);
      await deps.send(event, groupList(listed, s));
      return;
    }
    const chatId = match[1] ?? match[2] ?? '';
    const group = listed.find((entry) => entry.id === chatId);
    if (!group) {
      await deps.send(event, groupList(listed, s, t(s, 'telegram.groups.toast.gone')));
      return;
    }
    let notice: string | undefined;
    if (match[3] !== undefined) {
      const change = planGroupChange({ op: 'toggle', chatId, index: Number(match[3]) }, { ...group, pending: false });
      if (change.grants) {
        const saved = source.setGroupGrants(chatId, change.grants);
        if (saved) onLog(`[lineSelf] group ${chatId} now grants ${change.grants.length} thing(s), changed by ${event.userId} from LINE`);
        notice = t(s, saved ? change.done ?? 'telegram.groups.toast.saved' : 'telegram.groups.toast.failed');
      }
    }
    const fresh = (await source.listGroups()).find((entry) => entry.id === chatId) ?? group;
    await deps.send(event, groupCard(fresh, source.isConnectorOn, s, notice));
  }

  function requestNotice(user: { userId: string; displayName?: string }, group?: { title: string }, numbered = true): LineSelfAdminMessage {
    const s = deps.getStrings();
    const who = accountName({ id: user.userId, name: user.displayName ?? '' });
    const heading = group
      ? t(s, 'bot.lineSelf.admin.requestInGroup', { name: who, group: clipLine(group.title, MAX_NAME_CHARS) })
      : t(s, 'bot.lineSelf.admin.request', { name: who });
    const text = joined(heading, `ID ${user.userId}`, t(s, 'line.users.card.checkIdentity'));
    if (!numbered) return { text: joined(text, t(s, 'bot.lineSelf.admin.requestUseUsers')), buttons: [] };
    return {
      text,
      buttons: [
        { label: t(s, 'telegram.users.btn.approve'), line: usersLine({ op: 'approve', userId: user.userId }) },
        { label: t(s, 'telegram.users.btn.block'), line: usersLine({ op: 'block', userId: user.userId }) },
      ],
    };
  }

  return { users, groups, requestNotice };
}
