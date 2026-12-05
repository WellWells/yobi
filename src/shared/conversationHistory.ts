import { hasThreadMetaAnchor, parseConversationDoc, stripConversationMarkers, writeThreadMeta } from './conversationDoc';
import type { ConversationHeadingAliases, ThreadMeta } from './conversationDoc';

export const CONVERSATION_ID_RE = /^[A-Za-z0-9-]{6,64}$/;
export const VERSION_ID_RE = /^\d{13}-[a-z0-9]{6}$/;
export const CONVERSATION_VERSION_CAP = 50;
export const CONVERSATION_VERSION_MAX_BYTES = 10 * 1024 * 1024;

export type ConversationVersionReason = 'edit' | 'external' | 'restore' | 'notion';
export const CONVERSATION_VERSION_REASONS: readonly ConversationVersionReason[] = ['edit', 'external', 'restore', 'notion'];

export interface ConversationVersionEntry {
  vid: string;
  at: string;
  reason: ConversationVersionReason;
  title: string;
  bytes: number;
}

export type ConversationHistoryList =
  | { status: 'ok'; versions: ConversationVersionEntry[] }
  | { status: 'unversionable' }
  | { status: 'failed' };

export type ConversationRestoreResult =
  | { ok: true; content: string }
  | { ok: false; reason: 'missing' | 'failed' | 'tooLarge' };

const NO_ALIASES: ConversationHeadingAliases = {
  provider: new Set(), time: new Set(), prompt: new Set(), response: new Set(),
};

const THREAD_MARKER_LINE = /^﻿?<!--\s*yobi:thread\s/m;

export function canVersionConversation(raw: string): boolean {
  return hasThreadMetaAnchor(raw);
}

export function isConversationId(value: unknown): value is string {
  return typeof value === 'string' && CONVERSATION_ID_RE.test(value);
}

export function isVersionId(value: unknown): value is string {
  return typeof value === 'string' && VERSION_ID_RE.test(value);
}

export function threadOf(raw: string): ThreadMeta {
  return parseConversationDoc(raw, NO_ALIASES).thread;
}

export function conversationIdOf(raw: string): string | null {
  const id: unknown = threadOf(raw).id;
  return isConversationId(id) ? id : null;
}

export function comparableConversationText(raw: string): string {
  return stripConversationMarkers(raw.replace(/\r\n?/g, '\n'))
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '')
    .join('\n');
}

export function sameConversationText(a: string, b: string): boolean {
  return comparableConversationText(a) === comparableConversationText(b);
}

export function isConversationAppend(before: string, after: string): boolean {
  const old = comparableConversationText(before);
  const next = comparableConversationText(after);
  return next.startsWith(old) && (next.length === old.length || next[old.length] === '\n');
}

export function shouldKeepBeforeReload(before: string, after: string): boolean {
  if (!before.trim() || sameConversationText(before, after)) return false;
  return !isConversationAppend(before, after);
}

export function withConversationId(raw: string, newId: () => string): { raw: string; id: string } | null {
  if (!conversationIdOf(raw) && !canVersionConversation(raw)) return null;
  return stampConversationId(raw, newId);
}

export function stampConversationId(raw: string, newId: () => string): { raw: string; id: string } {
  const existing = conversationIdOf(raw);
  if (existing) return { raw, id: existing };
  const id = newId();
  return { raw: writeThreadMeta(raw, { ...threadOf(raw), id, v: 1 }), id };
}

const LEADING_THREAD_MARKER = /^\uFEFF?<!--\s*yobi:thread\s[^\n]*-->[ \t]*\r?\n(?:[ \t]*\r?\n)?/;

export function withoutLeadingThreadMarker(raw: string): string {
  const match = LEADING_THREAD_MARKER.exec(raw);
  return match ? raw.slice(match[0].length) : raw;
}

export function isThreadMarkerLine(line: string): boolean {
  return THREAD_MARKER_LINE.test(line.trim());
}

export function withoutConversationId(raw: string): string {
  if (!THREAD_MARKER_LINE.test(raw)) return raw;
  const thread = threadOf(raw);
  if (!('id' in thread)) return raw;
  const { id: _dropped, ...rest } = thread;
  return writeThreadMeta(raw, rest);
}

export function keepConversationId(current: string, thread: ThreadMeta): ThreadMeta {
  const id = conversationIdOf(current);
  return id ? { ...thread, id } : thread;
}

export function threadAfterRestore(version: ThreadMeta, current: ThreadMeta): ThreadMeta {
  const {
    threadUrl: _url, threadTurns: _turns, threadAt: _at, summary: _summary, summarizedTurns: _covered,
    id: _id, mcp: _mcp, kb: _kb, kbOnly: _kbOnly, web: _web, agent: _agent, notion: _notion, pinned: _pinned, ...rest
  } = version;
  return {
    ...rest,
    ...(current.notion !== undefined ? { notion: current.notion } : {}),
    ...(current.mcp !== undefined ? { mcp: current.mcp } : {}),
    ...(current.kb !== undefined ? { kb: current.kb } : {}),
    ...(current.kbOnly === true ? { kbOnly: true } : {}),
    ...(current.web !== undefined ? { web: current.web } : {}),
    ...(current.agent !== undefined ? { agent: current.agent } : {}),
    ...(current.pinned === true ? { pinned: true } : {}),
    ...(isConversationId(current.id) ? { id: current.id } : {}),
    v: 1,
  };
}

export function restoredConversation(version: string, current: string): string {
  return writeThreadMeta(version, threadAfterRestore(threadOf(version), threadOf(current)));
}

function isEntry(value: unknown): value is ConversationVersionEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return isVersionId(entry.vid)
    && typeof entry.at === 'string'
    && CONVERSATION_VERSION_REASONS.includes(entry.reason as ConversationVersionReason)
    && typeof entry.title === 'string'
    && typeof entry.bytes === 'number';
}

export function parseVersionIndex(value: unknown): ConversationVersionEntry[] {
  const list: unknown = value && typeof value === 'object' ? (value as { versions?: unknown }).versions : null;
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.filter(isEntry).filter((entry) => !seen.has(entry.vid) && Boolean(seen.add(entry.vid)));
}

export type RestoreBlock = 'sending' | 'awaiting' | 'editing' | 'translating';

export function restoreBlockReason(state: {
  pending: number;
  awaiting: boolean;
  draftOpen: boolean;
  translating?: boolean;
}): RestoreBlock | null {
  if (state.pending > 0) return 'sending';
  if (state.awaiting) return 'awaiting';
  if (state.draftOpen) return 'editing';
  if (state.translating) return 'translating';
  return null;
}

export function makeVersionId(now: number, random: () => number = Math.random): string {
  const suffix = Array.from({ length: 6 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(random() * 36)]).join('');
  return `${String(Math.max(0, Math.floor(now))).padStart(13, '0').slice(-13)}-${suffix}`;
}
