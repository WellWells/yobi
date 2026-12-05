import type { BotChatEvent } from '../botChat/types';

const DISCORD_EPOCH_MS = 1_420_070_400_000;

export function snowflakeTime(id: string): number | undefined {
  if (!/^\d{15,21}$/.test(id)) return undefined;
  return Number(BigInt(id) >> 22n) + DISCORD_EPOCH_MS;
}

export interface DiscordTextEvent extends BotChatEvent {
  channelId: string;
  messageId?: string;
  guildId?: string;
  displayName?: string;
  hasAttachments?: boolean;
}

interface RawAuthor {
  id?: string;
  username?: string;
  global_name?: string | null;
  bot?: boolean;
}

interface RawMessage {
  id?: string;
  type?: number;
  channel_id?: string;
  guild_id?: string;
  content?: string;
  author?: RawAuthor;
  member?: { nick?: string | null };
  mentions?: Array<{ id?: string }>;
  webhook_id?: string;
  attachments?: unknown[];
}

const TALK_TYPES: ReadonlySet<number> = new Set([0, 19]);

function mentionPattern(botId: string): RegExp {
  return new RegExp(`<@!?${botId}>`, 'g');
}

export function parseDiscordMessage(raw: unknown, botId: string): DiscordTextEvent | null {
  const message = (raw ?? {}) as RawMessage;
  const author = message.author;
  if (!author?.id || author.bot || message.webhook_id || !message.id || !message.channel_id) return null;
  if (!TALK_TYPES.has(message.type ?? 0)) return null;
  const content = typeof message.content === 'string' ? message.content : '';
  const guildId = message.guild_id;
  const mentionsBot = Boolean(botId) && (
    (message.mentions ?? []).some((user) => user.id === botId) || mentionPattern(botId).test(content)
  );
  const text = botId ? content.replace(mentionPattern(botId), ' ').replace(/\s+\n/g, '\n').trim() : content.trim();
  const displayName = message.member?.nick || author.global_name || author.username || undefined;
  const sentAt = snowflakeTime(message.id);
  return {
    userId: author.id,
    chatId: guildId ? message.channel_id : author.id,
    chatKind: guildId ? 'group' : 'user',
    channelId: message.channel_id,
    messageId: message.id,
    text,
    mentionsBot,
    ...(guildId ? { guildId } : {}),
    ...(displayName ? { displayName } : {}),
    ...(sentAt !== undefined ? { sentAt } : {}),
    ...((message.attachments?.length ?? 0) > 0 ? { hasAttachments: true } : {}),
  };
}

export interface DiscordButtonPress {
  interactionId: string;
  interactionToken: string;
  customId: string;
  userId: string;
  channelId: string;
  guildId?: string;
  messageId?: string;
  displayName?: string;
}

interface RawInteraction {
  id?: string;
  token?: string;
  type?: number;
  channel_id?: string;
  guild_id?: string;
  data?: { custom_id?: string; component_type?: number };
  member?: { nick?: string | null; user?: RawAuthor };
  user?: RawAuthor;
  message?: { id?: string };
}

export function parseDiscordButtonPress(raw: unknown): DiscordButtonPress | null {
  const interaction = (raw ?? {}) as RawInteraction;
  if (interaction.type !== 3 || interaction.data?.component_type !== 2) return null;
  const user = interaction.member?.user ?? interaction.user;
  const customId = interaction.data.custom_id ?? '';
  if (!interaction.id || !interaction.token || !interaction.channel_id || !user?.id || !customId) return null;
  const displayName = interaction.member?.nick || user.global_name || user.username || undefined;
  return {
    interactionId: interaction.id,
    interactionToken: interaction.token,
    customId,
    userId: user.id,
    channelId: interaction.channel_id,
    ...(interaction.guild_id ? { guildId: interaction.guild_id } : {}),
    ...(interaction.message?.id ? { messageId: interaction.message.id } : {}),
    ...(displayName ? { displayName } : {}),
  };
}

export function buttonPressEvent(press: DiscordButtonPress, text: string): DiscordTextEvent {
  return {
    userId: press.userId,
    chatId: press.guildId ? press.channelId : press.userId,
    chatKind: press.guildId ? 'group' : 'user',
    channelId: press.channelId,
    text,
    mentionsBot: true,
    sentAt: Date.now(),
    ...(press.guildId ? { guildId: press.guildId } : {}),
    ...(press.messageId ? { messageId: press.messageId } : {}),
    ...(press.displayName ? { displayName: press.displayName } : {}),
  };
}
