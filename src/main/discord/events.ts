import { remoteImages } from '../botChat/imageAttachments';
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
  referenced_message?: RawMessage;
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
  const quoted = message.referenced_message;
  const replied = message.type === 19 && quoted?.channel_id === message.channel_id && quoted.author?.id === author.id;
  const files = message.attachments?.length ? message.attachments : replied ? quoted.attachments : [];
  const images = remoteImages(files ?? [], 'discord');
  return {
    userId: author.id,
    chatId: guildId ? message.channel_id : author.id,
    chatKind: guildId ? 'group' : 'user',
    channelId: message.channel_id,
    messageId: message.id,
    text,
    mentionsBot,
    ...(images.length ? { imageFiles: images } : message.type === 19 || message.attachments?.length ? { imageMissing: true } : {}),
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
  data?: {
    custom_id?: string;
    component_type?: number;
    name?: string;
    options?: Array<{ name: string; type: number; value: string }>;
    resolved?: { attachments?: Record<string, unknown> };
  };
  member?: { nick?: string | null; user?: RawAuthor };
  user?: RawAuthor;
  message?: { id?: string };
}

export function discordImageCommand(raw: unknown): { id: string; token: string; event: DiscordTextEvent } | null {
  const interaction = (raw ?? {}) as RawInteraction;
  const data = interaction.data;
  const user = interaction.member?.user ?? interaction.user;
  if (interaction.type !== 2 || data?.name !== 'image' || !interaction.id || !interaction.token
    || !interaction.channel_id || !user?.id || user.bot) return null;
  const args = data.options?.find((option) => option.type === 3 && option.name === 'options')?.value ?? '';
  const file = data.options?.find((option) => option.type === 11 && option.name === 'file')?.value;
  const images = file ? remoteImages([data.resolved?.attachments?.[file]], 'discord') : [];
  return {
    id: interaction.id, token: interaction.token,
    event: {
      userId: user.id, chatId: interaction.guild_id ? interaction.channel_id : user.id,
      chatKind: interaction.guild_id ? 'group' : 'user', channelId: interaction.channel_id,
      text: `/image ${args}`.trim(), mentionsBot: true, sentAt: Date.now(),
      ...(images.length ? { imageFiles: images } : file ? { imageMissing: true } : {}),
    },
  };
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
