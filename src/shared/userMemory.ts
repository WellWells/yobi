import { BOT_PLATFORMS } from './types';
import type { BotPlatform } from './types';

export const MEMORY_TOTAL_MAX_CHARS = 2_000;
export const MEMORY_ENTRY_MAX_CHARS = 150;
export const MEMORY_MAX_OPS_PER_TURN = 8;
const MEMORY_FULL_MARGIN_CHARS = 40;

export function memoryNearlyFull(usedChars: number): boolean {
  return MEMORY_TOTAL_MAX_CHARS - usedChars < MEMORY_FULL_MARGIN_CHARS;
}

export function memoryRoomLeft(usedChars: number, replacing = 0): number {
  return Math.max(0, MEMORY_TOTAL_MAX_CHARS - usedChars + replacing);
}

export function worthSplitting(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  return lines.length > 1 || text.trim().length > MEMORY_ENTRY_MAX_CHARS;
}

export type UserMemorySource = 'chat' | 'agent' | 'bot' | 'manual';

export interface UserMemoryEntry {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  source: UserMemorySource;
  edited?: true;
  conversation?: string;
}

export type UserMemoryBotSelf = Record<BotPlatform, string[]>;

export function emptyBotSelf(): UserMemoryBotSelf {
  return Object.fromEntries(BOT_PLATFORMS.map((platform) => [platform, []])) as unknown as UserMemoryBotSelf;
}

export function botSelfFrom(raw: unknown, idList: (value: unknown) => string[]): UserMemoryBotSelf {
  const source = (raw && typeof raw === 'object') ? raw as Record<string, unknown> : {};
  return Object.fromEntries(BOT_PLATFORMS.map((platform) => [platform, idList(source[platform])])) as unknown as UserMemoryBotSelf;
}

export interface BotSelfChange {
  platform: keyof UserMemoryBotSelf;
  userId: string;
  self: boolean;
}

export interface UserMemorySnapshot {
  enabled: boolean;
  entries: UserMemoryEntry[];
  botSelf: UserMemoryBotSelf;
  usedChars: number;
  maxChars: number;
  entryMaxChars: number;
}

export type MemoryNoteOp = 'add' | 'update' | 'forget' | 'full' | 'review';

export interface MemoryNote {
  op: MemoryNoteOp;
  id?: string;
  text: string;
  prev?: string;
}

export const MEMORY_NOTE_KEYS: Record<MemoryNoteOp, string> = {
  add: 'memory.note.added',
  update: 'memory.note.updated',
  forget: 'memory.note.forgot',
  full: 'memory.note.full',
  review: 'memory.note.review',
};

export type MemoryEditFailure = 'empty' | 'full' | 'duplicate' | 'notFound' | 'changed';

export type MemoryEditResult =
  | { ok: true; snapshot: UserMemorySnapshot }
  | { ok: false; reason: MemoryEditFailure; snapshot: UserMemorySnapshot };

const LINE_SEPARATOR = 0x2028;
const PARAGRAPH_SEPARATOR = 0x2029;

function isControlChar(code: number): boolean {
  return code < 0x20 || code === 0x7f || code === LINE_SEPARATOR || code === PARAGRAPH_SEPARATOR;
}

const WRAPPING_QUOTES = /^["'“”「『]+|["'“”」』]+$/g;

export function cleanMemoryText(raw: string): string {
  return Array.from(raw ?? '', (char) => (isControlChar(char.codePointAt(0) ?? 0) ? ' ' : char))
    .join('')
    .replace(/-->/g, '->')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(WRAPPING_QUOTES, '')
    .trim();
}

export function memoryDedupeKey(text: string): string {
  return cleanMemoryText(text).toLowerCase().replace(/\s+/g, '').replace(/[.。!！]+$/u, '');
}

export function memoryUsedChars(entries: readonly UserMemoryEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.text.length, 0);
}

export function memoryIdNumber(id: string): number {
  const match = /^m(\d+)$/i.exec(id.trim());
  return match ? Number(match[1]) : Number.NaN;
}

export function canUndoMemoryNote(note: MemoryNote, entries: readonly UserMemoryEntry[]): boolean {
  if (!note.id) return false;
  const current = entries.find((entry) => entry.id === note.id);
  if (note.op === 'add') return current?.text === note.text;
  if (note.op === 'update') return current?.text === note.text && typeof note.prev === 'string' && note.prev !== '';
  if (note.op === 'forget') return !current;
  return false;
}

const NOTE_OPS: readonly MemoryNoteOp[] = ['add', 'update', 'forget', 'full', 'review'];

export function normalizeMemoryNotes(raw: unknown): MemoryNote[] {
  if (!Array.isArray(raw)) return [];
  const notes: MemoryNote[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Record<string, unknown>;
    const op = candidate.op as MemoryNoteOp;
    const text = typeof candidate.text === 'string' ? cleanMemoryText(candidate.text) : '';
    if (!NOTE_OPS.includes(op) || (!text && op !== 'review')) continue;
    const id = typeof candidate.id === 'string' && Number.isFinite(memoryIdNumber(candidate.id)) ? candidate.id : undefined;
    const prev = typeof candidate.prev === 'string' ? cleanMemoryText(candidate.prev) : '';
    notes.push({ op, text, ...(id ? { id } : {}), ...(prev ? { prev } : {}) });
  }
  return notes;
}
