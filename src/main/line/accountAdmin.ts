import type { messagingApi } from '@line/bot-sdk';
import { t } from '../i18n';
import { BOT_PLATFORM_NAMES } from '../../shared/types';
import { accountActorOf, accountName, applyAccountPress } from '../botPermissions/accountAdminPlan';
import type { AccountWrites, ManagedAccount } from '../botPermissions/accountAdminPlan';
import type { LineClient } from './client';
import type { LinePostbackEvent, LineTextEvent } from './events';
import { replyByToken } from './postbackRouter';
import { LINE_MANAGER_PUSHES_DAILY, isLineManager, takeLineManagerPush } from './manager';
import type { LineManagerCheck } from './manager';
import { lineAccountCardMessage, lineAccountListMessage, lineUnpairConfirmMessage, parseLineAccountAction } from './accountCards';
import type { LineAccountCardEnv } from './accountCards';

export interface LineAccountAdminSource extends AccountWrites {
  listAccounts: () => Promise<ManagedAccount[]>;
  getAccount: (userId: string) => Promise<ManagedAccount | null>;
  getManagerIds: () => Promise<string[]>;
  noteRequest: (profile: { userId: string; displayName?: string }) => Promise<boolean>;
}

export interface LineAccountAdminDeps extends LineManagerCheck {
  source: LineAccountAdminSource;
  getClient: () => LineClient | null;
  getStrings: () => Record<string, string>;
  takePush?: () => boolean;
}

export interface LineAccountAdmin {
  handleCommand: (event: LineTextEvent) => Promise<void>;
  handlePostback: (event: LinePostbackEvent, payload: string) => Promise<void>;
  handlePairingRequest: (event: LineTextEvent) => Promise<void>;
  tellInviteIssuer: (issuerId: string, userId: string) => Promise<void>;
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createLineAccountAdmin(deps: LineAccountAdminDeps): LineAccountAdmin {
  const { source, onLog } = deps;
  const takePush = deps.takePush ?? takeLineManagerPush;
  const isManager = (event: { userId: string; chatId: string; chatKind: string }): Promise<boolean> => isLineManager(event, deps);

  function reply(replyToken: string | undefined, message: string | messagingApi.FlexMessage): Promise<boolean> {
    return replyByToken(deps.getClient(), replyToken, message, onLog);
  }

  async function envFor(actorId: string): Promise<LineAccountCardEnv> {
    return { strings: deps.getStrings(), actor: await accountActorOf(actorId, source.getAccount), isConnectorOn: source.isConnectorOn };
  }

  async function replyList(replyToken: string | undefined, notice?: string): Promise<void> {
    const s = deps.getStrings();
    await reply(replyToken, lineAccountListMessage(await source.listAccounts(), s, notice) ?? (notice ? `${notice}\n\n${t(s, 'telegram.users.list.none')}` : t(s, 'telegram.users.list.none')));
  }

  async function handleCommand(event: LineTextEvent): Promise<void> {
    if (!(await isManager(event))) {
      onLog(`[line] /users refused for ${event.userId} — not an admin in a private chat`);
      await reply(event.replyToken, t(deps.getStrings(), 'line.users.ownerOnly'));
      return;
    }
    await replyList(event.replyToken);
  }

  async function handlePostback(event: LinePostbackEvent, payload: string): Promise<void> {
    if (event.chatKind !== 'user') {
      onLog(`[line] account-management tap in ${event.chatKind} ${event.chatId} — ignored`);
      return;
    }
    const action = parseLineAccountAction(payload);
    if (!action) {
      onLog(`[line] account-management tap from ${event.userId} with malformed data — ignored`);
      return;
    }
    const s = deps.getStrings();
    if (!(await isManager(event))) {
      onLog(`[line] account-management tap refused for ${event.userId} — not an admin`);
      await reply(event.replyToken, t(s, 'line.users.ownerOnly'));
      return;
    }
    if (action.op === 'list') {
      await replyList(event.replyToken);
      return;
    }
    const target = await source.getAccount(action.userId);
    if (!target) {
      await replyList(event.replyToken, t(s, 'telegram.users.toast.gone'));
      return;
    }
    const env = await envFor(event.userId);
    const outcome = await applyAccountPress(action, target, env.actor, source, (message) => onLog(`[line] ${message} from LINE`));
    const notice = outcome.toast ? t(s, outcome.toast) : undefined;
    if (outcome.view === 'list') {
      await replyList(event.replyToken, notice);
      return;
    }
    const fresh = (await source.getAccount(target.id)) ?? target;
    await reply(event.replyToken, outcome.view === 'confirm'
      ? lineUnpairConfirmMessage(fresh, s)
      : lineAccountCardMessage(fresh, env, notice ? { notice } : {}));
  }

  async function pushCards(account: ManagedAccount, managerIds: readonly string[], heading?: string): Promise<number> {
    const client = deps.getClient();
    if (!client) return 0;
    let sent = 0;
    for (const managerId of managerIds) {
      if (!takePush()) {
        onLog(`[line] ${account.id}'s card not pushed to ${managerId} — today's ${LINE_MANAGER_PUSHES_DAILY} pushes to managers are used`);
        break;
      }
      try {
        await client.pushFlex(managerId, lineAccountCardMessage(account, await envFor(managerId), heading ? { heading } : {}));
        sent += 1;
      } catch (err: unknown) {
        onLog(`[line] could not tell the owner ${managerId} about ${account.id}: ${errorText(err)}`);
      }
    }
    return sent;
  }

  async function handlePairingRequest(event: LineTextEvent): Promise<void> {
    if (event.chatKind !== 'user' || event.chatId !== event.userId || deps.isPairedUser(event.userId)) return;
    const s = deps.getStrings();
    let managers: string[] = [];
    try {
      managers = (await source.getManagerIds()).filter((id) => id !== event.userId);
    } catch (err: unknown) {
      onLog(`[line] could not read the owner's accounts: ${errorText(err)}`);
    }
    const displayName = await deps.getClient()?.getDisplayName(event.userId).catch(() => undefined);
    const announce = await source.noteRequest({ userId: event.userId, ...(displayName ? { displayName } : {}) }).catch((err: unknown) => {
      onLog(`[line] could not record ${event.userId}'s request: ${errorText(err)}`);
      return false;
    });
    if (managers.length === 0) {
      await reply(event.replyToken, t(s, 'bot.chat.pair.tip', { platform: BOT_PLATFORM_NAMES.line }));
      return;
    }
    await reply(event.replyToken, t(s, 'telegram.users.request.sent'));
    if (!announce) return;
    const account: ManagedAccount = (await source.getAccount(event.userId)) ?? {
      id: event.userId, name: displayName ?? '', state: 'requested', owner: false, admin: false, grants: [],
    };
    const sent = await pushCards(account, managers);
    if (sent > 0) onLog(`[line] ${event.userId}'s pairing request pushed to ${sent} account(s)`);
  }

  async function tellInviteIssuer(issuerId: string, userId: string): Promise<void> {
    try {
      if (issuerId === userId || !(await isManager({ userId: issuerId, chatId: issuerId, chatKind: 'user' }))) return;
      const account = await source.getAccount(userId);
      if (account?.state !== 'paired') return;
      await pushCards(account, [issuerId], t(deps.getStrings(), 'telegram.invite.used', { name: accountName(account) }));
    } catch (err: unknown) {
      onLog(`[line] could not tell ${issuerId} that their invite was used: ${errorText(err)}`);
    }
  }

  return { handleCommand, handlePostback, handlePairingRequest, tellInviteIssuer };
}
