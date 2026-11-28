/**
 * Every capability a Telegram / LINE bot user can be given, with its defaults in one row each.
 * `resolveBotRights` and the settings page read this table; nothing else decides who gets what.
 * A capability added without a row here fails typecheck (botPermissions.ts checks the grant list
 * against it).
 *
 * The audiences: the owner ("me"), a paired account with no grants, and a group — where a group's
 * own grants reach everyone in it, paired or not, once the owner has allowed that group.
 */
import { PUBLIC_DATA_CONNECTOR_IDS, readsAnyPage } from './builtinConnectors';

export type BotCapabilityKey = 'chat' | 'web' | 'download' | 'preview' | 'analyze' | 'agent' | 'local' | 'shell' | 'admin' | 'manage' | 'connectors';

export interface BotCapability {
  /** The "me" mark implies it. */
  owner: boolean;
  /** A paired account has it with no grant at all. */
  paired: boolean;
  /** It reaches group chats at all (through an account's own grant or the group's). */
  inGroups: boolean;
  /** A group may grant it to everyone in it, paired or not. */
  groupGrantable: boolean;
  /**
   * Ticked when the owner allows a group. A group the bot joins gets nothing — not even for paired
   * accounts — until the owner allows it in settings; allowing writes these, which stay editable.
   */
  groupPreselected: boolean;
}

/**
 * - chat: talking to the bot at all, on the chat kit of public lookups (YouTube, Maps reviews,
 *   weather, air quality, stocks, exchange rates, random). Pairing is chat.
 * - web, download: reach the internet for whoever asks — fine for a group, off until granted.
 * - preview: a pasted video link brings a low-quality copy of a short video before the menu (with
 *   download only). A choice even for "me", so never implied; a group cannot grant it, while an
 *   account's own grant still works in one.
 * - analyze: the analysis buttons under a pasted post, video or page — each one a model call on
 *   the owner's account, so it is given by name: an account's own grant, or a group's for everyone
 *   in it (never ticked when a group is allowed). The downloader alone does not bring it.
 * - agent: the full kit acts on the owner's computer and accounts (LLM steps, notifications,
 *   connector calls), so a group never grants it; a paired account's own grant still works there.
 * - local, shell: this computer; private chats only. shell is never implied, not even by "me".
 * - admin: managing accounts and groups from the chat and the flow commands kept for admins (on
 *   Telegram also /status, /restart) — the owner's bot and data, so private chats only. Telegram,
 *   LINE and LINE PC (`ADMIN_PLATFORMS`).
 * - manage: control Yobi itself (settings, flows, conversations, statistics, updates, restarts)
 *   through the Yobi connector, every change asked in the chat. The owner's by the mark; anyone
 *   else only by the owner's grant. Private chats only, on every platform.
 * - connectors: the owner's own data. An account's own grant follows the person into groups — only
 *   they get it there, and they chose to ask where the others read the answer. A group may be given a single connector for
 *   everyone in it; the settings page warns before that, and only the owner at the desk can do it
 *   (the chat cards offer public-data connectors alone). Never `connector:*` for a group. Writes stay
 *   the owner's alone, asked in whatever chat they ask from (`computeBotConnectorChanges`). A connector of public data
 *   alone (`publicDataConnector`) is also ticked when a group is allowed.
 */
export const BOT_CAPABILITIES: Readonly<Record<BotCapabilityKey, BotCapability>> = {
  chat: { owner: true, paired: true, inGroups: true, groupGrantable: true, groupPreselected: true },
  web: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
  download: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
  preview: { owner: false, paired: false, inGroups: true, groupGrantable: false, groupPreselected: false },
  analyze: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
  agent: { owner: true, paired: false, inGroups: true, groupGrantable: false, groupPreselected: false },
  local: { owner: true, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  shell: { owner: false, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  admin: { owner: false, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  manage: { owner: true, paired: false, inGroups: false, groupGrantable: false, groupPreselected: false },
  connectors: { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: false },
};

/** A connector that reads only public data: everything a group may have of it, preselected too. */
const PUBLIC_DATA_CONNECTOR: BotCapability = { owner: true, paired: false, inGroups: true, groupGrantable: true, groupPreselected: true };

/** Allowing a group gives it `chat`, not `web`: a connector that reads any public page is the owner's to turn on there. */
const ANY_PAGE_CONNECTOR: BotCapability = { ...PUBLIC_DATA_CONNECTOR, groupPreselected: false };

/** One connector's row: the public-data exception, or the connectors row. */
export function connectorCapability(serverId: string): BotCapability {
  if (!PUBLIC_DATA_CONNECTOR_IDS.includes(serverId)) return BOT_CAPABILITIES.connectors;
  return readsAnyPage(serverId) ? ANY_PAGE_CONNECTOR : PUBLIC_DATA_CONNECTOR;
}

/** The capabilities (besides public-data connectors) a group may grant — the table's `groupGrantable`. */
export type BotGroupCapability = 'chat' | 'web' | 'download' | 'analyze';
/** In the order the group cards number them: a capability added later goes last. */
export const GROUP_CAPABILITIES: readonly BotGroupCapability[] = ['chat', 'web', 'download', 'analyze'];
