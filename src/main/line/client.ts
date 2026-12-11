import { LineBotClient } from '@line/bot-sdk';
import type { messagingApi } from '@line/bot-sdk';

export const LINE_PUSH_MESSAGES_MAX = 5;

export interface LineBotInfo {
  basicId: string;
  displayName: string;
  chatMode: 'chat' | 'bot';
  userId?: string;
}

export interface LineClient {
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

export function createLineClient(channelAccessToken: string): LineClient {
  const client = LineBotClient.fromChannelAccessToken({ channelAccessToken });
  return {
    pushText: async (userId, text) => {
      await client.pushMessage({ to: userId, messages: [{ type: 'text', text }] });
    },
    pushImage: async (userId, imageUrl) => {
      await client.pushMessage({
        to: userId,
        messages: [{ type: 'image', originalContentUrl: imageUrl, previewImageUrl: imageUrl }],
      });
    },
    pushImages: async (userId, imageUrls) => {
      await client.pushMessage({
        to: userId,
        messages: imageUrls.slice(0, LINE_PUSH_MESSAGES_MAX).map((url) => ({ type: 'image', originalContentUrl: url, previewImageUrl: url })),
      });
    },
    pushVideo: async (userId, videoUrl, previewUrl) => {
      await client.pushMessage({
        to: userId,
        messages: [{ type: 'video', originalContentUrl: videoUrl, previewImageUrl: previewUrl }],
      });
    },
    pushFlex: async (userId, message) => {
      await client.pushMessage({ to: userId, messages: [message] });
    },
    replyText: async (replyToken, text) => {
      await client.replyMessage({ replyToken, messages: [{ type: 'text', text }] });
    },
    replyFlex: async (replyToken, message) => {
      await client.replyMessage({ replyToken, messages: [message] });
    },
    replyMessages: async (replyToken, messages) => {
      await client.replyMessage({ replyToken, messages: messages.slice(0, 5) });
    },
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
