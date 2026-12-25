import { createHash } from 'node:crypto';
import type { ParsedMessage } from '../../line/schema';
import { fillTemplate } from '../../../shared/fillTemplate';

export interface LineWatermark {
  lastTs: number;
  tailKeys: string[];
  updatedAt: string;
}

export interface LineWatermarkFile {
  chats: Record<string, LineWatermark>;
  readAt?: string;
}

export const GLOBAL_WATERMARK_KEY = '*';

export function readWatermarkFile(raw: unknown): LineWatermarkFile {
  if (!raw || typeof raw !== 'object') return { chats: {} };
  const chats = (raw as LineWatermarkFile).chats;
  if (!chats || typeof chats !== 'object') return { chats: {} };
  const { readAt } = raw as LineWatermarkFile;
  return { chats, ...(typeof readAt === 'string' && !Number.isNaN(Date.parse(readAt)) ? { readAt } : {}) };
}

export const WATERMARK_OVERLAP_MS = 600_000;

export interface TranscriptLabels {
  image: string;
  video: string;
  audio: string;
  file: string;
  location: string;
  contact: string;
  unsent: string;
  event: string;
  other: string;
  me: string;
}

const PLACEHOLDER_BY_TYPE: Record<string, keyof TranscriptLabels> = {
  image: 'image',
  video: 'video',
  audio: 'audio',
  location: 'location',
  contact: 'contact',
  unsent: 'unsent',
  event: 'event',
};

const DATE_CHARS = 10;

const PROMPT_HEADROOM = 0.85;
const BYTES_PER_CHAR = 3;
const FALLBACK_BUDGET = 4_000;

export function charBudgetFor(policy: { maxBytes: number | null; maxCharsPlusBreaks: number | null }): number {
  const chars = policy.maxCharsPlusBreaks
    ?? (policy.maxBytes ? Math.floor(policy.maxBytes / BYTES_PER_CHAR) : FALLBACK_BUDGET);
  return Math.floor(chars * PROMPT_HEADROOM);
}

export function messageTs(msg: ParsedMessage): number {
  const parsed = msg.sent_at ? Date.parse(msg.sent_at) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

type MaybeChatMessage = ParsedMessage & { chat_id?: string };

function hashKey(ts: number, fields: string[]): string {
  return `${ts}:${createHash('sha1').update(fields.join('|'), 'utf-8').digest('hex').slice(0, 12)}`;
}

function keyType(type: string): string {
  return type === 'post' ? 'link' : type;
}

function bodyFields(msg: ParsedMessage): string[] {
  return [msg.sender ?? '', keyType(msg.type), msg.content ?? '', msg.filename ?? '', msg.url ?? ''];
}

export function messageKey(msg: ParsedMessage): string {
  const chatId = (msg as MaybeChatMessage).chat_id;
  if (!chatId) return legacyMessageKey(msg);
  return hashKey(messageTs(msg), [`chat:${chatId}`, ...bodyFields(msg)]);
}

function legacyMessageKey(msg: ParsedMessage): string {
  return hashKey(messageTs(msg), bodyFields(msg));
}

function keyTs(key: string): number {
  return Number.parseInt(key.slice(0, key.indexOf(':')), 10) || 0;
}

function flatten(value: string | null | undefined): string {
  return (value ?? '').replace(/\s*\r?\n\s*/g, ' ').trim();
}

function messageBody(msg: ParsedMessage, labels: TranscriptLabels): string {
  const text = flatten(msg.content);
  if (msg.type === 'file') {
    const name = flatten(msg.filename) || text;
    return name ? `${labels.file} ${name}` : labels.file;
  }
  if (msg.type === 'post') {
    return flatten(msg.title) || flatten(msg.url) || text || labels.other;
  }
  if (text) return text;
  return labels[PLACEHOLDER_BY_TYPE[msg.type] ?? 'other'];
}

function dayOf(msg: ParsedMessage): string {
  return (msg.sent_at ?? '').slice(0, DATE_CHARS);
}

function speakerOf(msg: ParsedMessage, labels: TranscriptLabels): string {
  const name = msg.sender ?? '';
  return msg.from_me ? fillTemplate(labels.me, { name }) : name;
}

function lineOf(msg: ParsedMessage, labels: TranscriptLabels): string {
  const time = (msg.sent_at ?? '').slice(11, 16);
  return `${time} ${speakerOf(msg, labels)}：${messageBody(msg, labels)}`;
}

export function renderTranscript(messages: ParsedMessage[], labels: TranscriptLabels): string {
  const lines: string[] = [];
  let currentDay = '';
  for (const msg of messages) {
    const day = dayOf(msg);
    if (day && day !== currentDay) {
      lines.push(day);
      currentDay = day;
    }
    lines.push(lineOf(msg, labels));
  }
  return lines.join('\n');
}

export type TranscriptKeep = 'newest' | 'oldest';

export function keptMessages<T>(messages: T[], kept: number, keep: TranscriptKeep = 'newest'): T[] {
  return keep === 'oldest' ? messages.slice(0, kept) : messages.slice(messages.length - kept);
}

export function budgetedTranscript(
  messages: ParsedMessage[],
  maxChars: number,
  labels: TranscriptLabels,
  keep: TranscriptKeep = 'newest',
): { text: string; kept: number; dropped: number } {
  const cap = Math.max(0, maxChars);
  const days = new Set<string>();
  const order = messages.map((_, i) => i);
  if (keep === 'newest') order.reverse();
  let cost = 0;
  let count = 0;

  for (const i of order) {
    const day = dayOf(messages[i]);
    let add = lineOf(messages[i], labels).length + 1;
    if (day && !days.has(day)) add += day.length + 1;
    if (cost + add - 1 > cap) break;
    cost += add;
    if (day) days.add(day);
    count += 1;
  }

  const kept = keptMessages(messages, count, keep);
  return { text: renderTranscript(kept, labels), kept: kept.length, dropped: messages.length - kept.length };
}

export function pickUnreported(
  messages: ParsedMessage[],
  previous: LineWatermark | null,
  maxFresh?: number,
): ParsedMessage[] {
  const reported = new Set(previous?.tailKeys ?? []);
  const unreported = messages.filter((msg) => !reported.has(messageKey(msg)) && !reported.has(legacyMessageKey(msg)));
  return maxFresh === undefined ? unreported : unreported.slice(0, maxFresh);
}

export function advanceWatermark(
  previous: LineWatermark | null,
  delivered: ParsedMessage[],
  nowIso: string,
): LineWatermark {
  const advanced = Math.max(previous?.lastTs ?? 0, ...delivered.map(messageTs), 0);
  const lastTs = advanced > 0 ? advanced : Date.parse(nowIso);
  const cutoff = lastTs - WATERMARK_OVERLAP_MS;
  const tailKeys = new Set<string>();
  for (const key of previous?.tailKeys ?? []) {
    if (keyTs(key) >= cutoff) tailKeys.add(key);
  }
  for (const msg of delivered) {
    if (messageTs(msg) >= cutoff) tailKeys.add(messageKey(msg));
  }
  return { lastTs, tailKeys: [...tailKeys], updatedAt: nowIso };
}
