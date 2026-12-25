import { remoteImages } from '../botChat/imageAttachments';
import type { BotChatEvent } from '../botChat/types';

export interface SlackTextEvent extends BotChatEvent {
  channel: string;
  ts?: string;
  threadTs?: string;
  hasFiles?: boolean;
}

interface RawEvent {
  type?: string;
  subtype?: string;
  channel?: string;
  channel_type?: string;
  user?: string;
  bot_id?: string;
  text?: string;
  ts?: string;
  thread_ts?: string;
  files?: unknown[];
}

export function slackTime(ts: string | undefined): number | undefined {
  const seconds = Number(ts);
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1_000) : undefined;
}

function mentionPattern(botUserId: string): RegExp {
  return new RegExp(`<@${botUserId}(?:\\|[^>]*)?>`, 'g');
}

export function parseSlackEvent(raw: unknown, botUserId: string, retried: boolean): SlackTextEvent | null {
  const event = (raw ?? {}) as RawEvent;
  if (!event.user || event.bot_id || !event.channel || !event.ts) return null;
  if (event.user === botUserId) return null;
  if (event.subtype && event.subtype !== 'file_share' && event.subtype !== 'thread_broadcast') return null;
  const isDm = event.type === 'message' && event.channel_type === 'im';
  const isMention = event.type === 'app_mention';
  if (!isDm && !isMention) return null;
  const content = event.text ?? '';
  const text = (botUserId ? content.replace(mentionPattern(botUserId), ' ') : content).replace(/[ \t]+\n/g, '\n').trim();
  const sentAt = slackTime(event.ts);
  const images = remoteImages(event.files ?? [], 'slack');
  return {
    userId: event.user,
    chatId: isDm ? event.user : event.channel,
    chatKind: isDm ? 'user' : 'group',
    channel: event.channel,
    ts: event.ts,
    ...(event.thread_ts ? { imageReply: true } : { imageRoot: event.ts }),
    ...(event.thread_ts || !isDm ? { imageThread: event.thread_ts ?? event.ts } : {}),
    ...(isDm && !event.thread_ts ? {} : { threadTs: event.thread_ts ?? event.ts }),
    ...(images.length ? { imageFiles: images } : event.files?.length ? { imageMissing: true } : {}),
    text: decodeSlackText(text),
    mentionsBot: isMention,
    ...(sentAt !== undefined ? { sentAt } : {}),
    ...(retried ? { redelivered: true as const } : {}),
    ...((event.files?.length ?? 0) > 0 ? { hasFiles: true } : {}),
  };
}

export function decodeSlackText(text: string): string {
  return text
    .replace(/<(https?:\/\/[^|>]+)(?:\|[^>]*)?>/g, '$1')
    .replace(/<mailto:([^|>]+)(?:\|[^>]*)?>/g, '$1')
    .replace(/<[@#!][^|>]*\|([^>]+)>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export interface SlackButtonPress {
  actionId: string;
  userId: string;
  channel: string;
  messageTs?: string;
  threadTs?: string;
}

interface RawAction {
  type?: string;
  user?: { id?: string };
  channel?: { id?: string };
  container?: { channel_id?: string; message_ts?: string; thread_ts?: string };
  message?: { ts?: string; thread_ts?: string };
  actions?: Array<{ action_id?: string }>;
}

export function parseSlackButtonPress(raw: unknown): SlackButtonPress | null {
  const payload = (raw ?? {}) as RawAction;
  if (payload.type !== 'block_actions') return null;
  const actionId = payload.actions?.[0]?.action_id ?? '';
  const userId = payload.user?.id ?? '';
  const channel = payload.channel?.id ?? payload.container?.channel_id ?? '';
  if (!actionId || !userId || !channel) return null;
  const messageTs = payload.message?.ts ?? payload.container?.message_ts;
  const threadTs = payload.message?.thread_ts ?? payload.container?.thread_ts;
  return { actionId, userId, channel, ...(messageTs ? { messageTs } : {}), ...(threadTs ? { threadTs } : {}) };
}

export function slackImageCommand(raw: unknown): SlackTextEvent | null {
  const data = (raw ?? {}) as { command?: string; user_id?: string; channel_id?: string; text?: string; thread_ts?: string };
  if (data.command !== '/image' || !data.user_id || !data.channel_id) return null;
  const dm = isSlackDm(data.channel_id);
  return {
    userId: data.user_id, chatId: dm ? data.user_id : data.channel_id, chatKind: dm ? 'user' : 'group',
    text: `/image ${data.text ?? ''}`.trim(), channel: data.channel_id, mentionsBot: true, sentAt: Date.now(),
    ...(data.thread_ts ? { threadTs: data.thread_ts, imageThread: data.thread_ts } : {}),
  };
}

export function isSlackDm(channel: string): boolean {
  return channel.startsWith('D');
}

export function slackPressEvent(press: SlackButtonPress, text: string): SlackTextEvent {
  const dm = isSlackDm(press.channel);
  return {
    userId: press.userId,
    chatId: dm ? press.userId : press.channel,
    chatKind: dm ? 'user' : 'group',
    channel: press.channel,
    ...(dm && !press.threadTs ? {} : { threadTs: press.threadTs ?? press.messageTs, imageThread: press.threadTs ?? press.messageTs }),
    text,
    mentionsBot: true,
    sentAt: Date.now(),
  };
}
