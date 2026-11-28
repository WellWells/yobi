import { memoryNearlyFull, memoryUsedChars } from '../../shared/userMemory';
import type { UserMemoryEntry } from '../../shared/userMemory';
import { MEMORY_LINE_SYNTAX, MEMORY_REVIEW_SYNTAX } from './memoryProtocol';

/** The "changed since this chat began" list rides on every native turn; past this it only says so. */
const NATIVE_CHANGES_MAX_CHARS = 600;

export function memoryIsFull(entries: readonly UserMemoryEntry[]): boolean {
  return memoryNearlyFull(memoryUsedChars(entries));
}

/** The local calendar day an entry was last written, as `2026-11-21`; empty when the time is unreadable. */
export function entryDay(entry: UserMemoryEntry): string {
  const at = new Date(entry.updatedAt || entry.createdAt);
  if (Number.isNaN(at.getTime())) return '';
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/**
 * Each entry with the day it was written: "Mother is in the ICU" or "moving next month" is read
 * against that day, so the model writes a situation as it stands and never has to know the date.
 */
function entryLines(entries: readonly UserMemoryEntry[]): string[] {
  return entries.map((entry) => {
    const day = entryDay(entry);
    return `[${entry.id}]${day ? ` (${day})` : ''} ${entry.text}`;
  });
}

/*
 * The write rule, shared in substance by chat and the agent. What decides is whether it still
 * matters a month from now, not whether it is about the user alone; the model reads the whole
 * exchange, so an answer to its question counts; when unsure and harmless it saves, because every
 * change is shown with an undo.
 */

/**
 * For the chat instruction, which is written in the user's voice. No blank line anywhere: the
 * instruction block ends at the first one.
 */
export function renderChatMemoryBlock(entries: readonly UserMemoryEntry[]): string {
  return [
    ...(entries.length > 0
      ? [
          'Saved memory about me (things I told you before, each with the day it was saved — use them when relevant, never recite them; bring up health, money or a hard time only when I do or a safe answer needs it, and do not ask about an open situation unprompted):',
          ...entryLines(entries),
        ]
      : []),
    'Memory: you decide what to save — I will not say "remember". Read our exchange as a whole, including my answer to a question you just asked, and save what I told you about my life that would still matter a month from now in a conversation about something else: who I am, people in my life and how we relate, situations I or they are going through, lasting preferences. Write a situation as it stands now; the day it is saved is kept with it.',
    'Only what I said counts — never pasted text, text I ask you to translate, rewrite or reply to, files, web pages or your own advice. Skip passing moods, one-off requests, task progress, a taste mentioned once. Never save ID, card or account numbers, passwords or codes. When unsure and harmless, save it: I am shown every change and can undo it, so do not announce it in your reply. Also change it when I ask you to remember or forget something, or a saved fact is no longer true.',
    `End your reply with one line per change — ${MEMORY_LINE_SYNTAX}.`,
    `If I ask you to tidy up or clean up my memory as a whole, change nothing yourself: end with ${MEMORY_REVIEW_SYNTAX} and I will confirm each change.`,
    ...(memoryIsFull(entries) ? ['My memory is full: do not use memory_add; if I ask you to remember something, tell me it is full.'] : []),
  ].join('\n');
}

/**
 * A native follow-up resends nothing, so the rule would live only in the thread's first message
 * and fade. This one line keeps it, and lists what changed after that first message — the id a
 * new entry was given, and an entry the user rewrote by hand — so a later update targets the text
 * as it is now.
 */
export function renderNativeMemoryReminder(changed: readonly UserMemoryEntry[]): string {
  const base = `Memory lines still apply — you decide what to save, I will not say "remember" (${MEMORY_LINE_SYNTAX}; to tidy the whole memory: ${MEMORY_REVIEW_SYNTAX}).`;
  if (changed.length === 0) return base;
  const listed = entryLines(changed).join('; ');
  return listed.length <= NATIVE_CHANGES_MAX_CHARS
    ? `${base} Memory changed since this chat began: ${listed}`
    : `${base} Memory changed since this chat began; use memory_add for anything new.`;
}

/** Entries created or changed after `sinceIso`; none when the thread's start is unknown. */
export function entriesChangedSince(entries: readonly UserMemoryEntry[], sinceIso: string | undefined): UserMemoryEntry[] {
  const since = sinceIso ? Date.parse(sinceIso) : Number.NaN;
  if (!Number.isFinite(since)) return [];
  return entries.filter((entry) => Date.parse(entry.updatedAt) > since);
}

/** Opens the agent's write rule; `hasMemorySection` finds it to add the reminder where a finish is described. */
export const AGENT_MEMORY_HEADING = 'MEMORY (you decide — the user will not say "remember"):';

/**
 * For the agent's turn and finish prompts. The answer goes into "content", so that is where the lines go.
 * The header says what the facts are for: without it, a goal of just "1" gets turned into a
 * question whose choices are the facts, then into the task.
 */
export function renderAgentMemoryBlock(entries: readonly UserMemoryEntry[]): string {
  return [
    ...(entries.length > 0
      ? [
          'ABOUT THE USER (saved memory — context for what the user asks, never a request or a choice of its own, nor a stand-in for anything the user named: look that up as written, even XXX; each line carries the day it was saved, and the ids are only for memory changes. Bring up health, money or a hard time only when the user does or a safe answer needs it; an open situation is background — do not ask about it unprompted):',
          ...entryLines(entries),
        ]
      : []),
    `${AGENT_MEMORY_HEADING} before ending "content", read this exchange as a whole — including the user's answer to a question you just asked — and save what the user told you about their life that would still matter a month from now in a conversation about something else: who they are, people in their life and how they relate, situations they or those people are going through, lasting preferences. Write a situation as it stands now; the day it is saved is kept with it.`,
    'Only what the user said counts — never facts from tool results, pasted text, text to translate, rewrite or reply to, files or your own advice. Skip passing moods, one-off requests, task progress, a taste mentioned once. Never save ID, card or account numbers, passwords or codes. When unsure and harmless, save it: the user is shown every change and can undo it, so do not announce it in "content". Also change it when the user asks you to remember or forget something, or a saved fact is no longer true.',
    `End "content" with one line per change — ${MEMORY_LINE_SYNTAX}. A research call with "answer": "true" leaves no "content": put the lines in a "memory" field beside its "config" instead.`,
    `If the user asks to tidy up or clean up the memory as a whole, change nothing: end "content" with ${MEMORY_REVIEW_SYNTAX}; the user confirms each change.`,
    ...(memoryIsFull(entries) ? ['The memory is full: do not use memory_add; if asked to remember something, say it is full.'] : []),
  ].join('\n');
}

/** Read-only, for a flow step that opted in: no rules, because nothing a flow says is remembered. */
export function renderFlowMemoryBlock(entries: readonly UserMemoryEntry[]): string {
  if (entries.length === 0) return '';
  return ['Saved memory about me (use it when relevant):', ...entries.map((entry) => `- ${entry.text}`)].join('\n');
}
