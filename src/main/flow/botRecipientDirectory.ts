import { config } from '../config';
import { listBotContacts } from '../botDirectory';
import { chatNamesFrom } from '../flowExplainMaterial';
import { sendLog } from '../helpers';
import { getLangCache, t } from '../i18n';
import { loadUserMemory } from '../memory/memoryStore';
import { buildRecipientDirectory, directorySeenBy, EMPTY_RECIPIENT_DIRECTORY } from '../../shared/botRecipients';
import { pcInUse } from '../../shared/lineAccountsConfig';
import type { RecipientDirectory } from '../../shared/botRecipients';
import type { RecipientWording } from '../../shared/botRecipientQuestion';
import { SOCKET_BOT_SECRET_FIELDS } from '../../shared/types';
import type { BotPlatform, SocketBotPlatform } from '../../shared/types';

export function isSocketBotConfigured(platform: SocketBotPlatform): boolean {
  const section = config[platform] as unknown as Record<string, unknown> | undefined;
  if (!section?.enabled) return false;
  return SOCKET_BOT_SECRET_FIELDS[platform].every((field) => typeof section[field] === 'string' && Boolean((section[field] as string).trim()));
}

async function lineSelfChats(): Promise<Array<{ id: string; label: string }>> {
  if (!config.lineReaderEnabled || process.platform !== 'win32' || !pcInUse(config.lineAccounts)) return [];
  try {
    const [{ getSharedLineService }, { listLineSelfTargets }] = await Promise.all([
      import('../line/sharedService'),
      import('../lineSelf/targets'),
    ]);
    const { targets } = await listLineSelfTargets(getSharedLineService());
    return targets.map((target) => ({ id: target.id, label: target.name }));
  } catch (err: unknown) {
    sendLog(`⚠️ [Bot] Could not read LINE PC's chats for the recipients: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

export interface RecipientDirectoryOptions {
  lineSelfChats?: boolean;
}

export async function loadRecipientDirectory(options: RecipientDirectoryOptions = {}): Promise<RecipientDirectory> {
  const telegram = Boolean(config.telegram?.enabled && config.telegram.botToken);
  const line = Boolean(config.line?.enabled && config.line.channelAccessToken);
  const discord = isSocketBotConfigured('discord');
  const slack = isSocketBotConfigured('slack');
  const lineSelf = isSocketBotConfigured('lineSelf');
  if (!telegram && !line && !discord && !slack && !lineSelf) return EMPTY_RECIPIENT_DIRECTORY;
  const memory = await loadUserMemory().catch(() => null);
  return buildRecipientDirectory({
    telegram: {
      connected: telegram,
      pairedUsers: config.telegram?.pairing?.pairedUsers ?? [],
      channels: config.telegram?.channels ?? [],
    },
    line: { connected: line, pairedUsers: config.line?.pairing?.pairedUsers ?? [] },
    discord: { connected: discord, pairedUsers: config.discord?.pairing?.pairedUsers ?? [] },
    slack: { connected: slack, pairedUsers: config.slack?.pairing?.pairedUsers ?? [] },
    lineSelf: {
      connected: lineSelf,
      pairedUsers: config.lineSelf?.pairing?.pairedUsers ?? [],
      ...(lineSelf && options.lineSelfChats ? { chats: await lineSelfChats() } : {}),
    },
    self: memory?.botSelf ?? {},
  });
}

export interface BotRunAsker {
  owner: boolean;
  requester: { platform: BotPlatform; userId: string };
}

export async function botRunRecipients(asker: BotRunAsker): Promise<RecipientDirectory> {
  const lineSelfChats = asker.owner && asker.requester.platform === 'lineSelf';
  const directory = await loadRecipientDirectory({ lineSelfChats }).catch(() => EMPTY_RECIPIENT_DIRECTORY);
  return directorySeenBy(directory, asker.requester.platform, asker.requester.userId);
}

export function lazyRecipients(given?: RecipientDirectory): () => Promise<RecipientDirectory> {
  let directory = given ?? null;
  return async () => {
    directory ??= await loadRecipientDirectory({ lineSelfChats: true }).catch(() => EMPTY_RECIPIENT_DIRECTORY);
    return directory;
  };
}

export async function loadChatNames(): Promise<Map<string, string>> {
  const [directory, contacts] = await Promise.all([
    loadRecipientDirectory({ lineSelfChats: true }).catch(() => EMPTY_RECIPIENT_DIRECTORY),
    listBotContacts().catch(() => []),
  ]);
  return chatNamesFrom(directory.entries, contacts);
}

export function recipientWording(): RecipientWording {
  const strings = getLangCache();
  return {
    question: (choices) => t(strings, 'flow.build.recipient.question', { choices }),
    self: (name) => t(strings, 'flow.build.recipient.self', { name }),
    chat: (name) => t(strings, 'flow.build.recipient.chat', { name }),
    everyone: t(strings, 'flow.build.recipient.everyone'),
    separator: t(strings, 'flow.build.recipient.separator'),
  };
}
