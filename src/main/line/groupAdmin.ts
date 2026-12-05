import type { messagingApi } from '@line/bot-sdk';
import { t } from '../i18n';
import type { BotGroupGrant } from '../../shared/botPermissions';
import { planGroupChange } from '../botPermissions/groupAdminPlan';
import { LINE_JOIN_CARDS_DAILY, takeLineJoinCard } from '../botPermissions/groupApproval';
import type { ManagedGroup } from '../botPermissions/groupAdminPlan';
import type { LineClient } from './client';
import type { LinePostbackEvent, LineTextEvent } from './events';
import { replyByToken } from './postbackRouter';
import { LINE_MANAGER_PUSHES_DAILY, isLineManager, takeLineManagerPush } from './manager';
import { lineGroupCardMessage, lineGroupListMessage, parseLineGroupAction } from './groupCards';
import type { LineGroupCardEnv } from './groupCards';

export {
  LINE_GROUP_ADMIN_PREFIX,
  lineGroupActionData,
  lineGroupCardMessage,
  lineGroupListMessage,
  parseLineGroupAction,
} from './groupCards';
export type { LineGroupCardEnv } from './groupCards';

export interface LineGroupAdminSource {
  listGroups: () => Promise<ManagedGroup[]>;
  setGrants: (chatId: string, grants: BotGroupGrant[] | null) => boolean;
  isConnectorOn: (serverId: string) => boolean;
  getManagerIds: () => Promise<string[]>;
}

export interface LineGroupAdminDeps {
  source: LineGroupAdminSource;
  getClient: () => LineClient | null;
  getStrings: () => Record<string, string>;
  onLog: (message: string) => void;
  isPairedUser: (userId: string) => boolean;
  isFlowAdmin?: (chatId: string, userId: string) => Promise<boolean>;
  takePush?: () => boolean;
}

export interface LineGroupAdmin {
  handleCommand: (event: LineTextEvent) => Promise<void>;
  handlePostback: (event: LinePostbackEvent, payload: string) => Promise<void>;
  offerJoinedGroup: (group: { chatId: string; title?: string }) => Promise<number>;
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createLineGroupAdmin(deps: LineGroupAdminDeps): LineGroupAdmin {
  const { source, onLog } = deps;
  const takePush = deps.takePush ?? takeLineManagerPush;
  const env = (): LineGroupCardEnv => ({ strings: deps.getStrings(), isConnectorOn: source.isConnectorOn });

  const isManager = (event: { userId: string; chatId: string; chatKind: string }): Promise<boolean> => isLineManager(event, deps);

  function reply(replyToken: string | undefined, message: string | messagingApi.FlexMessage): Promise<boolean> {
    return replyByToken(deps.getClient(), replyToken, message, onLog);
  }

  async function replyList(replyToken: string | undefined, groups: readonly ManagedGroup[], notice?: string): Promise<void> {
    const s = deps.getStrings();
    await reply(replyToken, lineGroupListMessage(groups, s, notice) ?? t(s, 'telegram.groups.list.none'));
  }

  async function handleCommand(event: LineTextEvent): Promise<void> {
    if (!(await isManager(event))) {
      onLog(`[line] /groups refused for ${event.userId} — not an admin in a private chat`);
      await reply(event.replyToken, t(deps.getStrings(), 'line.groups.ownerOnly'));
      return;
    }
    await replyList(event.replyToken, await source.listGroups());
  }

  async function handlePostback(event: LinePostbackEvent, payload: string): Promise<void> {
    if (event.chatKind !== 'user') {
      onLog(`[line] group-management tap in ${event.chatKind} ${event.chatId} — ignored`);
      return;
    }
    const action = parseLineGroupAction(payload);
    if (!action) {
      onLog(`[line] group-management tap from ${event.userId} with malformed data — ignored`);
      return;
    }
    const s = deps.getStrings();
    if (!(await isManager(event))) {
      onLog(`[line] group-management tap refused for ${event.userId} — not an admin`);
      await reply(event.replyToken, t(s, 'line.groups.ownerOnly'));
      return;
    }
    const groups = await source.listGroups();
    if (action.op === 'list') {
      await replyList(event.replyToken, groups);
      return;
    }
    const group = groups.find((entry) => entry.id === action.chatId);
    if (!group) {
      await replyList(event.replyToken, groups, t(s, 'telegram.groups.toast.gone'));
      return;
    }
    const change = planGroupChange(action, group);
    let notice = change.refusal ? t(s, change.refusal) : undefined;
    if (change.grants !== undefined) {
      if (!source.setGrants(group.id, change.grants)) {
        notice = t(s, 'telegram.groups.toast.failed');
      } else {
        onLog(`[line] group ${group.id} ${change.grants === null ? 'put back to pending' : `allowed (${change.grants.length} grant(s))`} from LINE`);
        notice = t(s, change.done ?? 'telegram.groups.toast.saved');
      }
    }
    const fresh = (await source.listGroups()).find((entry) => entry.id === group.id) ?? group;
    await reply(event.replyToken, lineGroupCardMessage(fresh, env(), notice ? { notice } : {}));
  }

  async function offerJoinedGroup(group: { chatId: string; title?: string }): Promise<number> {
    const client = deps.getClient();
    if (!client) return 0;
    const card = lineGroupCardMessage(
      { id: group.chatId, ...(group.title ? { title: group.title } : {}), pending: true, grants: [] },
      env(),
      { joined: true },
    );
    let managerIds: string[];
    try {
      managerIds = await source.getManagerIds();
    } catch (err: unknown) {
      onLog(`[line] could not read who gets group ${group.chatId}'s approval card: ${errorText(err)}`);
      return 0;
    }
    let sent = 0;
    for (const managerId of managerIds) {
      if (!takePush()) {
        onLog(`[line] group ${group.chatId}'s approval card not pushed to ${managerId} — today's ${LINE_MANAGER_PUSHES_DAILY} pushes to managers are used`);
        break;
      }
      try {
        await client.pushFlex(managerId, card);
        sent += 1;
      } catch (err: unknown) {
        onLog(`[line] could not tell the owner ${managerId} about group ${group.chatId}: ${errorText(err)}`);
      }
    }
    if (sent > 0) onLog(`[line] group ${group.chatId}'s approval card pushed to ${sent} account(s)`);
    return sent;
  }

  return { handleCommand, handlePostback, offerJoinedGroup };
}

export function withJoinCard<G extends { chatId: string; title?: string }>(
  notice: ((group: G) => boolean | void) | undefined,
  admin: Pick<LineGroupAdmin, 'offerJoinedGroup'> | null,
  onLog: (message: string) => void = () => {},
): (group: G) => void {
  return (group) => {
    if (notice?.(group) !== true || !admin) return;
    if (!takeLineJoinCard()) {
      onLog(`[line] group ${group.chatId}'s approval card not pushed — today's ${LINE_JOIN_CARDS_DAILY} are used`);
      return;
    }
    void admin.offerJoinedGroup(group);
  };
}
