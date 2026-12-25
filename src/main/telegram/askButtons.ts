import { randomBytes } from 'node:crypto';
import { clipLine } from '../../shared/textBudget';
import { t } from '../i18n';
import { answerPress, telegramCallbackData } from './callbackRouter';
import { flowButtonRows } from './flowButtons';
import type { TelegramContext } from './commandHandlers';

export const ASK_BUTTON_CB_PREFIX = 'ak';

const ANSWERED_PAYLOAD = '-';

const ASK_BUTTON_TTL_MS = 24 * 60 * 60_000;

const LABEL_MAX = 40;

interface AskButtonRecord {
  runId: string;
  chatId: number;
  userId: number;
  choices: string[];
  createdAt: number;
  messageId?: number;
}

const live = new Map<string, AskButtonRecord>();

type InlineButton = { text: string; callback_data: string };
export type AskKeyboard = { inline_keyboard: InlineButton[][] };

export interface RetiredAsk {
  chatId: number;
  messageId: number;
  choices: string[];
}

export interface AskMarkupApi {
  editMessageReplyMarkup: (chatId: number, messageId: number, other: { reply_markup: AskKeyboard }) => Promise<unknown>;
}

function prune(now: number): void {
  for (const [token, record] of live) {
    if (now - record.createdAt > ASK_BUTTON_TTL_MS) live.delete(token);
  }
}

function label(choice: string): string {
  return clipLine(choice, LABEL_MAX);
}

function chosenKeyboard(strings: Record<string, string>, choice: string): AskKeyboard {
  return {
    inline_keyboard: [[{
      text: t(strings, 'telegram.ask.chosen', { choice: label(choice) }),
      callback_data: telegramCallbackData(ASK_BUTTON_CB_PREFIX, ANSWERED_PAYLOAD),
    }]],
  };
}

export function askKeyboard(
  owner: { runId: string; chatId: number; userId: number },
  choices: readonly string[],
  now = Date.now(),
): AskKeyboard {
  prune(now);
  retireAskButtons(owner.chatId, owner.userId);
  const token = randomBytes(12).toString('base64url');
  live.set(token, { ...owner, choices: [...choices], createdAt: now });
  const buttons = choices.map((choice, index) => ({ label: label(choice), index, rowStart: index === 0 }));
  return {
    inline_keyboard: flowButtonRows(buttons).map((row) => row.map((button) => ({
      text: button.label,
      callback_data: telegramCallbackData(ASK_BUTTON_CB_PREFIX, `${token}:${button.index}`),
    }))),
  };
}

export function noteAskMessage(chatId: number, userId: number, messageId: number): void {
  for (const record of live.values()) {
    if (record.chatId === chatId && record.userId === userId && record.messageId === undefined) record.messageId = messageId;
  }
}

export function retireAskButtons(chatId: number, userId: number, waitingRunId?: string): RetiredAsk[] {
  const retired: RetiredAsk[] = [];
  for (const [token, record] of live) {
    if (record.chatId !== chatId || record.userId !== userId || record.runId === waitingRunId) continue;
    live.delete(token);
    if (record.messageId !== undefined) retired.push({ chatId, messageId: record.messageId, choices: record.choices });
  }
  return retired;
}

export async function clearRetiredButtons(
  api: AskMarkupApi | undefined,
  retired: readonly RetiredAsk[],
  strings: Record<string, string>,
  typed?: string,
): Promise<void> {
  if (!api) return;
  await Promise.all(retired.map((ask) => {
    const chosen = typed === undefined ? undefined : ask.choices.find((choice) => choice.trim() === typed.trim());
    const keyboard = chosen === undefined ? { inline_keyboard: [] } : chosenKeyboard(strings, chosen);
    return Promise.resolve()
      .then(() => api.editMessageReplyMarkup(ask.chatId, ask.messageId, { reply_markup: keyboard }))
      .catch(() => undefined);
  }));
}

export function clearAskButtons(): void {
  live.clear();
}

export interface AskButtonDeps {
  getStrings: () => Record<string, string>;
  pendingRunId: (chatId: number, userId: number) => string | null;
  answer: (ctx: TelegramContext, answer: string) => Promise<void>;
  onLog: (message: string) => void;
}

async function retireKeyboard(ctx: TelegramContext, keyboard: AskKeyboard): Promise<void> {
  await ctx.editMessageReplyMarkup({ reply_markup: keyboard }).catch(() => undefined);
}

export async function handleAskButton(ctx: TelegramContext, payload: string, deps: AskButtonDeps): Promise<void> {
  const s = deps.getStrings();
  if (payload === ANSWERED_PAYLOAD) {
    await answerPress(ctx, deps.onLog, { text: t(s, 'telegram.ask.alreadyAnswered') });
    return;
  }
  const match = /^([\w-]{16}):(\d{1,2})$/.exec(payload);
  const record = match ? live.get(match[1]) : undefined;
  const chatId = ctx.chat?.id;
  const userId = ctx.from?.id;
  if (!match || !record || chatId === undefined || userId === undefined) {
    await answerPress(ctx, deps.onLog, { text: t(s, 'telegram.ask.expired'), show_alert: true });
    await retireKeyboard(ctx, { inline_keyboard: [] });
    return;
  }
  if (record.chatId !== chatId || record.userId !== userId) {
    await answerPress(ctx, deps.onLog, { text: t(s, 'telegram.ask.otherUser'), show_alert: true });
    return;
  }
  const choice = record.choices[Number(match[2])];
  if (choice === undefined || deps.pendingRunId(chatId, userId) !== record.runId) {
    live.delete(match[1]);
    await answerPress(ctx, deps.onLog, { text: t(s, 'telegram.ask.expired'), show_alert: true });
    await retireKeyboard(ctx, { inline_keyboard: [] });
    return;
  }
  live.delete(match[1]);
  deps.onLog(`[telegram] question answered with button ${Number(match[2]) + 1} by ${userId}`);
  await answerPress(ctx, deps.onLog);
  await retireKeyboard(ctx, chosenKeyboard(s, choice));
  await deps.answer(ctx, choice);
}
