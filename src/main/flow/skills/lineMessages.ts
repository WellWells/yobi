import type { CheckpointStore } from '../checkpoint';
import { makeCheckpointStore } from '../checkpoint';
import { fillTemplate as fill } from '../../../shared/fillTemplate';
import { resolveLineRange, type ResolvedRange } from './lineRange';
import { planTranscript, type ChatBatch } from './lineBudget';
import {
  advanceWatermark,
  charBudgetFor,
  GLOBAL_WATERMARK_KEY,
  keptMessages,
  messageTs,
  pickUnreported,
  readWatermarkFile,
  WATERMARK_OVERLAP_MS,
  type LineWatermark,
  type LineWatermarkFile,
  type TranscriptKeep,
  type TranscriptLabels,
} from './lineTranscript';
import { readUnreadChats } from './lineUnreadChats';
import { envelope } from './dataSources';
import { loadNewsMemory, saveNewsMemory } from './newsMemory';
import { config as appConfig } from '../../config';
import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import { detectProvider, PROVIDER_PROMPT_POLICIES } from '../../providers';
import type { FlowExecutorDeps } from '../types';
import { FlowUserError } from '../userError';
import type { ChatSummary, MessageHit, ReaderAccess, SearchOptions } from '../../line/reader';
import type { ParsedMessage } from '../../line/schema';
import { MAX_LIMIT, saneLimit } from '../../line/schema';
import { appLinePcInUse, appPcNow, flowLineAccount, resolveAppLineAccount } from '../../line/flowLineAccount';
import { lineLoginEndedError } from '../../line/errors';
import { linePcMissing, writtenLineAccount } from './lineStepAccount';

export interface LineReaderLike {
  listChats(opts?: { query?: string; chatType?: string; limit?: number }): ChatSummary[];
  searchMessages(opts?: SearchOptions): MessageHit[];
  access(): ReaderAccess;
}

export interface LineReadErrorLabels {
  noChatMatch: string;
  tooManyChats: string;
  starved: string;
}

export interface LineReadDeps {
  getReader: () => Promise<LineReaderLike>;
  store: CheckpointStore<LineWatermarkFile>;
  labels: TranscriptLabels;
  errorLabels: LineReadErrorLabels;
  cutNotes: { older: string; later: string };
  moreChatsNote?: string;
  maxChars: number;
  now: () => Date;
  staleNote?: () => Promise<string>;
  log?: (message: string) => void;
}

const DEFAULT_LIMIT = 200;

const MAX_MATCHED_CHATS = 20;

interface ResolvedChat {
  chatId: string;
  chatName: string;
}

function toSeconds(ms: number): number {
  return Math.floor(ms / 1000);
}

function resolveOne(chats: ChatSummary[], wanted: string, labels: LineReadErrorLabels): ResolvedChat[] {
  const byId = chats.find((chat) => chat.chat_id === wanted);
  if (byId) return [{ chatId: byId.chat_id, chatName: byId.name }];

  const lowered = wanted.toLowerCase();
  const exact = chats.filter((chat) => chat.name.toLowerCase() === lowered);
  const matches = exact.length > 0 ? exact : chats.filter((chat) => chat.name.toLowerCase().includes(lowered));
  if (matches.length === 0) throw new Error(fill(labels.noChatMatch, { name: wanted }));
  if (matches.length > MAX_MATCHED_CHATS) {
    throw new Error(fill(labels.tooManyChats, {
      name: wanted,
      count: String(matches.length),
      max: String(MAX_MATCHED_CHATS),
    }));
  }
  return matches.map((chat) => ({ chatId: chat.chat_id, chatName: chat.name }));
}

function resolveChats(reader: LineReaderLike, raw: string, labels: LineReadErrorLabels): ResolvedChat[] {
  const wanted = raw.split(',').map((entry) => entry.trim()).filter(Boolean);
  if (wanted.length === 0 && raw.trim()) {
    throw new FlowUserError('flow.error.listOnlySeparators', { value: raw.trim() }, `line_read: "${raw.trim()}" names no chat`);
  }
  if (wanted.length === 0) return [];
  const chats = reader.listChats({ limit: MAX_LIMIT });
  const seen = new Set<string>();
  const out: ResolvedChat[] = [];
  for (const entry of wanted) {
    for (const resolved of resolveOne(chats, entry, labels)) {
      if (seen.has(resolved.chatId)) continue;
      seen.add(resolved.chatId);
      out.push(resolved);
    }
  }
  return out;
}

function tagWithChat(messages: ParsedMessage[]): ParsedMessage[] {
  return messages.map((msg) => {
    const chatName = (msg as MessageHit).chat_name;
    return chatName ? { ...msg, sender: `[${chatName}] ${msg.sender ?? ''}`.trim() } : msg;
  });
}

function upperOf(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

function lowerOf(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

interface FetchArgs {
  chatId: string | null;
  query: string;
  limit: number;
  range: ResolvedRange;
  previous: LineWatermark | null;
  nowMs: number;
}

interface QueryWindow {
  sinceMs: number | null;
  untilMs: number | null;
  order: 'asc' | 'desc';
  limit: number;
}

function search(reader: LineReaderLike, args: FetchArgs, window: QueryWindow): ParsedMessage[] {
  const sinceTs = window.sinceMs === null ? undefined : toSeconds(window.sinceMs);
  const untilTs = window.untilMs === null ? undefined : toSeconds(window.untilMs);
  if (sinceTs !== undefined && untilTs !== undefined && sinceTs > untilTs) return [];
  return reader.searchMessages({
    query: args.query || undefined,
    chatId: args.chatId ?? undefined,
    excludeOfficial: args.chatId === null,
    sinceTs,
    untilTs,
    order: window.order,
    limit: window.limit,
  });
}

function fetchMessages(reader: LineReaderLike, args: FetchArgs): ParsedMessage[] {
  const { limit, range, previous, nowMs } = args;
  if (previous === null) {
    const newest = search(reader, args, { sinceMs: range.sinceMs, untilMs: range.untilMs, order: 'desc', limit });
    return [...newest].reverse();
  }

  const nextSecondMs = (toSeconds(previous.lastTs) + 1) * 1000;
  const overlap = search(reader, args, {
    sinceMs: lowerOf(range.sinceMs, previous.lastTs - WATERMARK_OVERLAP_MS),
    untilMs: upperOf(range.untilMs, Math.min(nowMs, nextSecondMs)),
    order: 'asc',
    limit: Math.min(MAX_LIMIT, limit + previous.tailKeys.length),
  }).filter((msg) => messageTs(msg) <= previous.lastTs);
  const forward = search(reader, args, {
    sinceMs: lowerOf(range.sinceMs, nextSecondMs),
    untilMs: upperOf(range.untilMs, nowMs),
    order: 'asc',
    limit,
  });
  return [...overlap, ...forward];
}

export async function runLineRead(
  config: Record<string, string>,
  stepId: string,
  deps: LineReadDeps,
): Promise<string> {
  const log = deps.log ?? (() => undefined);
  const limit = saneLimit(config.limit, DEFAULT_LIMIT);
  const query = (config.query ?? '').trim();
  const sinceLastRun = config.sinceLastRun === 'true';
  const nowDate = deps.now();
  const nowMs = nowDate.getTime();
  const preset = (config.range ?? '').trim() || 'all';
  const catchesUp = preset === 'weekly' && !sinceLastRun;
  const saved = sinceLastRun || catchesUp ? await loadNewsMemory(deps.store, stepId) : null;
  const previousFile = readWatermarkFile(saved);
  const range = resolveLineRange(config, nowDate, previousFile.readAt ? Date.parse(previousFile.readAt) : null);
  const isRolling = ['last7d', 'weekly', 'last30d'].includes(preset);

  const reader = await deps.getReader();
  const named = resolveChats(reader, config.chat ?? '', deps.errorLabels);
  const staleNote = (await deps.staleNote?.()) ?? '';

  const hadMemory = Object.keys(previousFile.chats).length > 0;
  const keep: TranscriptKeep = sinceLastRun ? 'oldest' : 'newest';

  const unreadRead = preset === 'unread'
    ? await readUnreadChats(reader.access(), { chatIds: named.map((chat) => chat.chatId), query, limit, sinceLastRun, previous: previousFile.chats })
    : null;
  const unread = unreadRead?.chats ?? null;
  const targets = unread ?? named;
  const global = !unread && named.length === 0;
  const keys = global ? [GLOBAL_WATERMARK_KEY] : named.map((chat) => chat.chatId);
  const reads = unread?.map(({ chatId, previous, fresh, more }) => ({ key: chatId, previous, fresh, more })) ?? keys.map((key) => {
    const previous = sinceLastRun ? previousFile.chats[key] ?? null : null;
    const fetched = fetchMessages(reader, {
      chatId: global ? null : key,
      query,
      limit: Math.min(limit + 1, MAX_LIMIT),
      range: previous && isRolling ? { sinceMs: null, untilMs: null } : range,
      previous,
      nowMs,
    });
    const wanted = sinceLastRun ? pickUnreported(fetched, previous) : fetched;
    return { key, previous, fresh: previous ? wanted.slice(0, limit) : wanted.slice(-limit), more: wanted.length > limit };
  });
  const batches: ChatBatch[] = reads.map(({ fresh }, index) => ({
    name: global ? '' : targets[index].chatName,
    messages: global ? tagWithChat(fresh) : fresh,
    keep,
  }));

  const comesNext = (dropped: number): boolean => sinceLastRun && (dropped > 0 || reads.some(({ previous, more }) => more && (previous !== null || unread !== null)));
  const isCut = (dropped: number): boolean => dropped > 0 || (preset !== 'all' && reads.some(({ more }) => more));
  const cutNote = (dropped: number): string => (comesNext(dropped) ? deps.cutNotes.later : isCut(dropped) ? deps.cutNotes.older : '');
  const moreChats = unreadRead?.moreChats && deps.moreChatsNote ? fill(deps.moreChatsNote, { count: String(targets.length) }) : '';
  const noteFor = (count: number, dropped: number): string => [
    staleNote, ...(count > 0 ? [fill(cutNote(dropped), { count: String(count) }), moreChats] : []),
  ].filter(Boolean).join('\n');
  const { output, kept } = assemble(batches, { targets, global, hadMemory, sinceLastRun, noteFor, deps, log });
  if (sinceLastRun) {
    const nowIso = new Date(nowMs).toISOString();
    const next = {
      chats: {
        ...(unread ? recentWatermarks(previousFile.chats, nowMs) : {}),
        ...nextWatermarks(reads, kept, keep, nowIso, staleNote !== ''),
      },
    };
    await saveNewsMemory(deps.store, stepId, saved, next, { news: reads.flatMap(({ key }, index) => (kept[index] > 0 ? [`${key} ${next.chats[key].lastTs}`] : [])).join() });
  } else if (catchesUp) {
    const newest = Math.max(0, ...reads.flatMap(({ fresh }) => fresh.map(messageTs)));
    const readAt = staleNote === '' ? nowDate.toISOString() : newest > 0 ? new Date(newest + 1_000).toISOString() : '';
    if (readAt) await saveNewsMemory(deps.store, stepId, saved, { chats: {}, readAt }, { news: kept.some((count) => count > 0) ? 'weekly' : '' });
  }

  return envelope(...output);
}

function nextWatermarks(
  reads: { key: string; previous: LineWatermark | null; fresh: ParsedMessage[] }[],
  kept: number[],
  keep: TranscriptKeep,
  nowIso: string,
  stale: boolean,
): Record<string, LineWatermark> {
  const next: Record<string, LineWatermark> = {};
  reads.forEach(({ key, previous, fresh }, index) => {
    const delivered = keptMessages(fresh, kept[index], keep);
    if (previous === null && delivered.length === 0 && (fresh.length > 0 || stale)) return;
    next[key] = advanceWatermark(previous, delivered, nowIso);
  });
  return next;
}

const WATERMARK_KEPT_MS = 30 * 86_400_000;
const WATERMARKS_KEPT = 300;

function recentWatermarks(chats: Record<string, LineWatermark>, nowMs: number): Record<string, LineWatermark> {
  return Object.fromEntries(Object.entries(chats)
    .filter(([, { updatedAt }]) => nowMs - Date.parse(updatedAt) <= WATERMARK_KEPT_MS)
    .sort(([, a], [, b]) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, WATERMARKS_KEPT));
}

interface AssembleContext {
  targets: ResolvedChat[];
  global: boolean;
  hadMemory: boolean;
  sinceLastRun: boolean;
  noteFor: (count: number, dropped: number) => string;
  deps: LineReadDeps;
  log: (message: string) => void;
}

function assemble(
  batches: ChatBatch[],
  ctx: AssembleContext,
): { output: [string, Record<string, string>]; kept: number[] } {
  const { targets, global, deps } = ctx;
  const headings = targets.length > 1;
  const plan = planTranscript(batches, deps.maxChars, deps.labels, { headings });
  if (plan.starved) throw new Error(deps.errorLabels.starved);

  const shown = plan.sections
    .flatMap((section, index) => keptMessages(batches[index].messages, section.kept, batches[index].keep))
    .sort((a, b) => messageTs(a) - messageTs(b));

  const contributing = plan.sections.filter((section) => section.kept > 0);
  const chatName = global
    ? ''
    : (targets.length === 1 ? targets[0].chatName : contributing.map((section) => section.name).join(', '));
  const chatCount = global
    ? new Set(shown.map((msg) => (msg as MessageHit).chat_id).filter(Boolean)).size
    : contributing.length;

  const label = global ? 'all chats' : (targets.length === 1 ? targets[0].chatName : `${targets.length} chats`);
  ctx.log(`💬 [Flow] line_read: ${plan.kept} message(s) from ${label}${plan.dropped > 0 ? ` (${plan.dropped} dropped to fit)` : ''}`);

  const output: [string, Record<string, string>] = [plan.text, {
    count: String(plan.kept),
    dropped: String(plan.dropped),
    chatName,
    chatCount: String(chatCount),
    firstAt: shown[0]?.sent_at ?? '',
    lastAt: shown[shown.length - 1]?.sent_at ?? '',
    isFirstRun: ctx.sinceLastRun && !ctx.hadMemory ? '1' : '0',
    note: ctx.noteFor(plan.kept, plan.dropped),
  }];
  return { output, kept: plan.sections.map((section) => section.kept) };
}

const lineWatermarkStore = makeCheckpointStore<LineWatermarkFile>('line_read');

function errorLabels(): LineReadErrorLabels {
  const strings = getLangCache();
  return {
    noChatMatch: t(strings, 'flow.skill.line_read.error.noChatMatch'),
    tooManyChats: t(strings, 'flow.skill.line_read.error.tooManyChats'),
    starved: t(strings, 'flow.skill.line_read.error.starved'),
  };
}

function transcriptLabels(): TranscriptLabels {
  const strings = getLangCache();
  return {
    image: t(strings, 'lineRead.placeholder.image'),
    video: t(strings, 'lineRead.placeholder.video'),
    audio: t(strings, 'lineRead.placeholder.audio'),
    file: t(strings, 'lineRead.placeholder.file'),
    location: t(strings, 'lineRead.placeholder.location'),
    contact: t(strings, 'lineRead.placeholder.contact'),
    unsent: t(strings, 'lineRead.placeholder.unsent'),
    event: t(strings, 'lineRead.placeholder.event'),
    other: t(strings, 'lineRead.placeholder.other'),
    me: t(strings, 'lineRead.speaker.me'),
  };
}

function cutNotes(): LineReadDeps['cutNotes'] {
  const strings = getLangCache();
  return { older: t(strings, 'lineRead.note.older'), later: t(strings, 'lineRead.note.later') };
}

function pcStaleNote(since: number | null): string {
  if (since === null) return '';
  const time = new Date(since).toLocaleString('sv-SE', { hour12: false }).slice(0, 16);
  return t(getLangCache(), 'lineRead.note.stale', { time });
}

export async function execLineRead(
  config: Record<string, string>,
  stepId: string,
  deps: FlowExecutorDeps,
): Promise<string> {
  let giveBack: (() => void) | undefined;
  let staleNote = async (): Promise<string> => '';
  try {
    return await runLineRead(config, stepId, {
      getReader: async () => {
        if (!appConfig.lineReaderEnabled) {
          throw new FlowUserError(
            'flow.error.lineReaderOff',
            {},
            'the LINE connector is off — enable it in Settings before a flow can read LINE messages',
          );
        }
        const account = await flowLineAccount(writtenLineAccount(config), resolveAppLineAccount, appLinePcInUse, appPcNow);
        const { getSharedLineAccounts, getSharedLineService, linePcStaleSince } = await import('../../line/sharedService');
        if (!account) staleNote = async () => pcStaleNote(await linePcStaleSince());
        if (!account) return getSharedLineService().getReader().catch(async (err: unknown) => { throw await linePcMissing(err); });
        if (account.forPc) sendLog(`[line_read] LINE for PC is signed out; reading the same LINE user's account signed in from Yobi (${account.name})`);
        const registry = getSharedLineAccounts();
        if (account.signedOut && account.ended) throw lineLoginEndedError();
        if (!account.signedOut) {
          for (const note of await registry.ensureFresh(account.id)) sendLog(`[line_read] ${account.name}: ${note}`);
        }
        const service = registry.service(account.id);
        service.beginCall();
        giveBack = () => service.endCall();
        return service.getReader();
      },
      store: lineWatermarkStore,
      labels: transcriptLabels(),
      errorLabels: errorLabels(),
      cutNotes: cutNotes(),
      moreChatsNote: t(getLangCache(), 'lineRead.note.moreChats'),
      maxChars: charBudgetFor(PROVIDER_PROMPT_POLICIES[detectProvider(deps.getTargetUrl())]),
      now: () => new Date(),
      staleNote: () => staleNote(),
      log: sendLog,
    });
  } finally {
    giveBack?.();
  }
}
