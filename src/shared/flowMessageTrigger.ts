import { MESSAGE_SOURCE_PLATFORMS } from './types';
import type { MessageSourcePlatform, TriggerConfig } from './types';

export const MESSAGE_TRIGGER_VAR = 'message';
export const MESSAGE_TRIGGER_FIELDS = ['text', 'from', 'chat', 'platform', 'files', 'count'] as const;
export type MessageTriggerField = typeof MESSAGE_TRIGGER_FIELDS[number];
export const MESSAGE_FILES_VAR = `${MESSAGE_TRIGGER_VAR}.files`;

export const MESSAGE_TRIGGER_VARS: readonly string[] = [
  MESSAGE_TRIGGER_VAR,
  ...MESSAGE_TRIGGER_FIELDS.map((field) => `${MESSAGE_TRIGGER_VAR}.${field}`),
];

export const MAX_MESSAGE_CHATS = 20;

export const MESSAGE_PLATFORM_NAMES: Readonly<Record<MessageSourcePlatform, string>> = {
  lineSelf: 'LINE',
  telegram: 'Telegram',
};

export function isMessageSourcePlatform(value: unknown): value is MessageSourcePlatform {
  return typeof value === 'string' && (MESSAGE_SOURCE_PLATFORMS as readonly string[]).includes(value);
}

export function hasMessageTrigger(triggers: readonly TriggerConfig[]): boolean {
  return triggers.some((trigger) => trigger.type === 'message');
}

export function messageTriggerChats(trigger: Pick<TriggerConfig, 'messageChats'>): string[] {
  const out: string[] = [];
  for (const raw of trigger.messageChats ?? []) {
    const chat = typeof raw === 'string' ? raw.trim() : '';
    if (chat && !out.includes(chat)) out.push(chat);
  }
  return out;
}

export function messageTriggerAccount(trigger: Pick<TriggerConfig, 'messagePlatform' | 'messageAccount'>): string {
  if (trigger.messagePlatform !== 'lineSelf') return '';
  const written: unknown = trigger.messageAccount ?? '';
  const account = typeof written === 'string' ? written.trim() : JSON.stringify(written);
  return account.toLowerCase() === 'pc' ? '' : account;
}

function fold(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim();
}

export function messageKeywords(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[,，、;；\n]+/)
    .map((word) => word.trim())
    .filter(Boolean);
}

export function matchesMessageKeywords(text: string, keywords: readonly string[]): boolean {
  if (keywords.length === 0) return true;
  const said = fold(text);
  return keywords.some((word) => said.includes(fold(word)));
}

export function messageChatMatches(chat: { id: string; name: string }, wanted: readonly string[]): boolean {
  const name = fold(chat.name);
  return wanted.some((entry) => entry === chat.id || (name !== '' && fold(entry) === name));
}
