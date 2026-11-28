import { MESSAGE_SOURCE_PLATFORMS } from './types';
import type { MessageSourcePlatform, TriggerConfig } from './types';

/**
 * A "message" trigger runs its flow when someone writes in a chat it hears: a LINE group or friend
 * on this computer, or a Telegram group the user's bot is in. Lines that come together (an album, a
 * thought typed over several lines) are one run. The run is seeded with what was said:
 *   {{message}}           every line as "name: text", a picture or file as its kind in brackets
 *   {{message.text}}      the words alone, one message per line
 *   {{message.from}}      who wrote, each name once
 *   {{message.chat}}      the chat's name
 *   {{message.platform}}  "LINE" or "Telegram"
 *   {{message.files}}     the pictures and files, one path per line (fetched only when referenced)
 *   {{message.count}}     how many messages the run carries
 * Its pictures and files are the run's own files, so a bot step may attach them.
 */
export const MESSAGE_TRIGGER_VAR = 'message';
export const MESSAGE_TRIGGER_FIELDS = ['text', 'from', 'chat', 'platform', 'files', 'count'] as const;
export type MessageTriggerField = typeof MESSAGE_TRIGGER_FIELDS[number];
export const MESSAGE_FILES_VAR = `${MESSAGE_TRIGGER_VAR}.files`;

/** Every variable a message trigger seeds. */
export const MESSAGE_TRIGGER_VARS: readonly string[] = [
  MESSAGE_TRIGGER_VAR,
  ...MESSAGE_TRIGGER_FIELDS.map((field) => `${MESSAGE_TRIGGER_VAR}.${field}`),
];

/** A trigger hears at most this many chats: each is a query LINE's database answers every few seconds. */
export const MAX_MESSAGE_CHATS = 20;

/** How each source is named where people read it (the same in every language). */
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

/** The chats a trigger hears: trimmed, blanks dropped, each once, in the order written. */
export function messageTriggerChats(trigger: Pick<TriggerConfig, 'messageChats'>): string[] {
  const out: string[] = [];
  for (const raw of trigger.messageChats ?? []) {
    const chat = typeof raw === 'string' ? raw.trim() : '';
    if (chat && !out.includes(chat)) out.push(chat);
  }
  return out;
}

/** Folded for comparing what people type: full-width letters as ASCII, any case. */
function fold(text: string): string {
  return text.normalize('NFKC').toLowerCase().trim();
}

/** Words split on commas, semicolons (ASCII or full-width) and new lines; blank → [] (every message). */
export function messageKeywords(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[,，、;；\n]+/)
    .map((word) => word.trim())
    .filter(Boolean);
}

/** Whether a message's text holds any of the words, in any case and width; no words = yes. */
export function matchesMessageKeywords(text: string, keywords: readonly string[]): boolean {
  if (keywords.length === 0) return true;
  const said = fold(text);
  return keywords.some((word) => said.includes(fold(word)));
}

/**
 * Whether a chat is one the trigger names: by its id as stored, or by its name as people see it
 * (any case and width) — the AI build and a hand-written flow name chats, the editor stores ids.
 */
export function messageChatMatches(chat: { id: string; name: string }, wanted: readonly string[]): boolean {
  const name = fold(chat.name);
  return wanted.some((entry) => entry === chat.id || (name !== '' && fold(entry) === name));
}
