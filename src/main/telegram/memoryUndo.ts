/**
 * One-tap "undo" under a Telegram answer that changed the personal memory. The model may save a
 * fact on its own; on the phone the user needs a way to take it back without opening Yobi.
 *
 * `callback_data` carries only a random token: the note it undoes is kept here, bound to the chat
 * and the person it was shown to, for a day and only in memory (gone when the bot stops). A press
 * is checked again against the memory file and the pairing as they are at that moment — the same
 * rule a bot answer writes under — and the undo is applied inside the store's lock, only while it
 * would still do what it says (`canUndoMemoryNote`).
 */
import { randomBytes } from 'node:crypto';
import { canUndoMemoryNote } from '../../shared/userMemory';
import type { MemoryNote } from '../../shared/userMemory';
import { clipLine } from '../../shared/textBudget';
import { t } from '../i18n';
import { botMemoryContext } from '../memory/memoryContext';
import { memoryAccess } from '../memory/memoryRules';
import { undoMemoryNote } from '../memory/memoryState';
import { updateUserMemory } from '../memory/memoryStore';
import { telegramCallbackData } from './callbackRouter';
import type { TelegramContext } from './commandHandlers';

export const MEMORY_UNDO_CB_PREFIX = 'mu';

/** The data of a button that stays once its note was undone; pressing it only says so. */
const UNDONE_PAYLOAD = '-';

const MEMORY_UNDO_TTL_MS = 24 * 60 * 60_000;

/** The note's own line is in the message above; the button only needs enough to tell it apart. */
const LABEL_MAX = 24;

const UNDOABLE_OPS: ReadonlySet<MemoryNote['op']> = new Set(['add', 'update', 'forget']);

type InlineButton = { text: string; callback_data: string };
export type MemoryUndoKeyboard = { inline_keyboard: InlineButton[][] };

interface UndoItem {
  token: string;
  note: MemoryNote;
  state: 'live' | 'undone' | 'gone';
}

/** The buttons of one answer, so a press can redraw its siblings as they stand. */
interface UndoGroup {
  chatId: number;
  userId: number;
  createdAt: number;
  items: UndoItem[];
}

const live = new Map<string, UndoGroup>();

/** The notes a button could take back: a change that landed, with an id (never review or full). */
export function undoableMemoryNotes(notes: readonly MemoryNote[]): MemoryNote[] {
  return notes.filter((note) => UNDOABLE_OPS.has(note.op) && Boolean(note.id)
    && (note.op !== 'update' || (typeof note.prev === 'string' && note.prev !== '')));
}

function prune(now: number): void {
  for (const [token, group] of live) {
    if (now - group.createdAt > MEMORY_UNDO_TTL_MS) live.delete(token);
  }
}

function keyboardOf(group: UndoGroup, strings: Record<string, string>): MemoryUndoKeyboard {
  const single = group.items.length === 1;
  const rows: InlineButton[][] = [];
  for (const item of group.items) {
    if (item.state === 'gone') continue;
    const text = clipLine(item.note.text, LABEL_MAX);
    rows.push([item.state === 'undone'
      ? { text: t(strings, 'telegram.memory.undone', { text }), callback_data: telegramCallbackData(MEMORY_UNDO_CB_PREFIX, UNDONE_PAYLOAD) }
      : {
          text: single ? t(strings, 'telegram.memory.undoOne') : t(strings, 'telegram.memory.undo', { text }),
          callback_data: telegramCallbackData(MEMORY_UNDO_CB_PREFIX, item.token),
        }]);
  }
  return { inline_keyboard: rows };
}

/**
 * The undo buttons for an answer's notes, minted for this person in this chat; undefined when no
 * note can be undone, or the chat is not the person's own private chat (memory never changes there).
 */
export function memoryUndoKeyboard(
  owner: { chatId: number; userId: number },
  notes: readonly MemoryNote[] | undefined,
  strings: Record<string, string>,
  now = Date.now(),
): MemoryUndoKeyboard | undefined {
  const undoable = undoableMemoryNotes(notes ?? []);
  if (undoable.length === 0 || owner.chatId !== owner.userId) return undefined;
  prune(now);
  const group: UndoGroup = {
    chatId: owner.chatId,
    userId: owner.userId,
    createdAt: now,
    items: undoable.map((note) => ({ token: randomBytes(12).toString('base64url'), note: { ...note }, state: 'live' })),
  };
  for (const item of group.items) live.set(item.token, group);
  return keyboardOf(group, strings);
}

export function clearMemoryUndoButtons(): void {
  live.clear();
}

type UndoOutcome = 'done' | 'stale' | 'denied';

/** Re-checks who is pressing against the memory file and pairing as they are now, then undoes. */
async function applyUndo(note: MemoryNote, chatId: number, userId: number): Promise<UndoOutcome> {
  let outcome: UndoOutcome = 'stale';
  await updateUserMemory((state) => {
    if (memoryAccess(state.enabled, botMemoryContext(state, 'telegram', String(chatId), String(userId))) !== 'readWrite') {
      outcome = 'denied';
      return null;
    }
    if (!canUndoMemoryNote(note, state.entries)) return null;
    const next = undoMemoryNote(state, note, new Date().toISOString());
    if (!next) return null;
    outcome = 'done';
    return { state: next, result: true };
  });
  return outcome;
}

export interface MemoryUndoDeps {
  getStrings: () => Record<string, string>;
  onLog: (message: string) => void;
}

async function redraw(ctx: TelegramContext, keyboard: MemoryUndoKeyboard): Promise<void> {
  await ctx.editMessageReplyMarkup({ reply_markup: keyboard }).catch(() => undefined);
}

function dropGroup(group: UndoGroup): void {
  for (const item of group.items) {
    live.delete(item.token);
    if (item.state === 'live') item.state = 'gone';
  }
}

export async function handleMemoryUndoButton(ctx: TelegramContext, payload: string, deps: MemoryUndoDeps): Promise<void> {
  const s = deps.getStrings();
  if (payload === UNDONE_PAYLOAD) {
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.alreadyUndone') });
    return;
  }
  const group = /^[\w-]{16}$/.test(payload) ? live.get(payload) : undefined;
  const item = group?.items.find((candidate) => candidate.token === payload);
  const chatId = ctx.chat?.id;
  const userId = ctx.from?.id;
  if (!group || !item || item.state !== 'live' || chatId === undefined || userId === undefined) {
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.undoExpired'), show_alert: true });
    await redraw(ctx, group ? keyboardOf(group, s) : { inline_keyboard: [] });
    return;
  }
  if (group.chatId !== chatId || group.userId !== userId) {
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.undoOtherUser'), show_alert: true });
    return;
  }
  if (Date.now() - group.createdAt > MEMORY_UNDO_TTL_MS) {
    dropGroup(group);
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.undoExpired'), show_alert: true });
    await redraw(ctx, { inline_keyboard: [] });
    return;
  }
  // Taken before anything is awaited, so a second press cannot undo twice.
  live.delete(item.token);
  item.state = 'gone';
  let outcome: UndoOutcome;
  try {
    outcome = await applyUndo(item.note, chatId, userId);
  } catch (err: unknown) {
    deps.onLog(`[telegram] memory undo failed: ${err instanceof Error ? err.message : String(err)}`);
    item.state = 'live';
    live.set(item.token, group);
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.undoFailed'), show_alert: true });
    return;
  }
  if (outcome === 'denied') {
    deps.onLog(`[telegram] memory undo refused for ${userId} — this account may not change the memory now`);
    dropGroup(group);
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.undoDenied'), show_alert: true });
    await redraw(ctx, { inline_keyboard: [] });
    return;
  }
  if (outcome === 'stale') {
    await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.undoStale'), show_alert: true });
    await redraw(ctx, keyboardOf(group, s));
    return;
  }
  item.state = 'undone';
  deps.onLog(`[telegram] memory ${item.note.op} ${item.note.id ?? ''} undone by ${userId}`);
  await ctx.answerCallbackQuery({ text: t(s, 'telegram.memory.undoneToast') });
  await redraw(ctx, keyboardOf(group, s));
}
