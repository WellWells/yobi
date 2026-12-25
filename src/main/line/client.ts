import { HTTPFetchError, LineBotClient } from '@line/bot-sdk';
import type { messagingApi } from '@line/bot-sdk';
import { downloadLineImage } from '../botChat/imageAttachments';

export const LINE_PUSH_MESSAGES_MAX = 5;

export interface LineBotInfo {
  basicId: string;
  displayName: string;
  chatMode: 'chat' | 'bot';
  userId?: string;
}

export interface LineClient {
  downloadImage?: (messageId: string) => Promise<string>;
  pushText: (userId: string, text: string) => Promise<void>;
  pushImage: (userId: string, imageUrl: string) => Promise<void>;
  pushImages: (userId: string, imageUrls: readonly string[]) => Promise<void>;
  pushVideo: (userId: string, videoUrl: string, previewUrl: string) => Promise<void>;
  pushFlex: (userId: string, message: messagingApi.FlexMessage) => Promise<void>;
  replyText: (replyToken: string, text: string) => Promise<void>;
  replyFlex: (replyToken: string, message: messagingApi.FlexMessage) => Promise<void>;
  replyMessages: (replyToken: string, messages: messagingApi.Message[]) => Promise<void>;
  getBotInfo: () => Promise<LineBotInfo>;
  getWebhookActive: () => Promise<boolean | undefined>;
  getDisplayName: (userId: string) => Promise<string | undefined>;
  getGroupName: (groupId: string) => Promise<string | undefined>;
  getMemberName: (chatKind: 'group' | 'room', chatId: string, userId: string) => Promise<string | undefined>;
}

export function clientUntil(client: LineClient | null, signal: AbortSignal | undefined): LineClient | null {
  if (!client || !signal) return client;
  const until = <A extends unknown[]>(send: (...args: A) => Promise<void>) => async (...args: A): Promise<void> => {
    signal.throwIfAborted();
    await send(...args);
  };
  return {
    ...client,
    pushText: until(client.pushText),
    pushImage: until(client.pushImage),
    pushImages: until(client.pushImages),
    pushFlex: until(client.pushFlex),
    replyText: until(client.replyText),
  };
}

function refusal({ message, status, body }: HTTPFetchError): string {
  try {
    const { message: said } = JSON.parse(body) as { message?: unknown };
    return typeof said === 'string' && said ? `LINE API ${status}: ${said}` : message;
  } catch {
    return message;
  }
}

async function sent(call: Promise<unknown>): Promise<void> {
  try {
    await call;
  } catch (err: unknown) {
    if (err instanceof HTTPFetchError) err.message = refusal(err);
    throw err;
  }
}

function picture(url: string): messagingApi.ImageMessage {
  return { type: 'image', originalContentUrl: url, previewImageUrl: url };
}

export function createLineClient(channelAccessToken: string): LineClient {
  const client = LineBotClient.fromChannelAccessToken({ channelAccessToken });
  const push = (to: string, messages: messagingApi.Message[]): Promise<void> => sent(client.pushMessage({ to, messages }));
  const reply = (replyToken: string, messages: messagingApi.Message[]): Promise<void> => sent(client.replyMessage({ replyToken, messages }));
  return {
    downloadImage: (messageId) => downloadLineImage(messageId, channelAccessToken),
    pushText: (userId, text) => push(userId, [{ type: 'text', text }]),
    pushImage: (userId, imageUrl) => push(userId, [picture(imageUrl)]),
    pushImages: (userId, imageUrls) => push(userId, imageUrls.slice(0, LINE_PUSH_MESSAGES_MAX).map(picture)),
    pushVideo: (userId, videoUrl, previewUrl) => push(userId, [{ type: 'video', originalContentUrl: videoUrl, previewImageUrl: previewUrl }]),
    pushFlex: (userId, message) => push(userId, [message]),
    replyText: (replyToken, text) => reply(replyToken, [{ type: 'text', text }]),
    replyFlex: (replyToken, message) => reply(replyToken, [message]),
    replyMessages: (replyToken, messages) => reply(replyToken, messages.slice(0, 5)),
    getBotInfo: async () => {
      const info = await client.getBotInfo();
      return { basicId: info.basicId, displayName: info.displayName, chatMode: info.chatMode, userId: info.userId };
    },
    getWebhookActive: async () => {
      try {
        const endpoint = await client.getWebhookEndpoint();
        return endpoint.active;
      } catch {
        return undefined;
      }
    },
    getDisplayName: async (userId) => {
      try {
        const profile = await client.getProfile(userId);
        return profile.displayName;
      } catch {
        return undefined;
      }
    },
    getGroupName: async (groupId) => {
      try {
        return (await client.getGroupSummary(groupId)).groupName;
      } catch {
        return undefined;
      }
    },
    getMemberName: async (chatKind, chatId, userId) => {
      try {
        const profile = chatKind === 'group'
          ? await client.getGroupMemberProfile(chatId, userId)
          : await client.getRoomMemberProfile(chatId, userId);
        return profile.displayName;
      } catch {
        return undefined;
      }
    },
  };
}
