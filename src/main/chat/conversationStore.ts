import * as fs from 'node:fs/promises';
import {
  appendTurn,
  hasThreadMetaAnchor,
  parseConversationDoc,
  readThreadSummary,
  replaceTurnMeta,
  replaceTurnResponse,
  writeThreadMeta,
} from '../../shared/conversationDoc';
import type { TurnTranslationRequest, TurnTranslationResult } from '../../shared/translate';
import type {
  ConversationDoc,
  ConversationHeadingAliases,
  ThreadMeta,
  TurnMeta,
} from '../../shared/conversationDoc';
import type { ResponseEditRequest, ResponseEditResult } from '../../shared/types';
import { threadAfterSend, threadOf, withConversationId } from '../../shared/conversationHistory';
import { notionDocParts, writeNotionDoc } from '../../shared/notion/notionDoc';
import { writeFileAtomic } from '../atomicWrite';
import { createFileQueue } from '../fileQueue';
import { newConversationId, recordConversationVersion } from '../history/conversationHistory';
import { loadMarkdownHeadingAliases } from '../files';
import { getLangCache, t } from '../i18n';

export interface LoadedConversation {
  raw: string;
  doc: ConversationDoc;
}

export function conversationAliases(): Promise<ConversationHeadingAliases> {
  return loadMarkdownHeadingAliases();
}

function label(strings: Record<string, string>, key: string, fallback: string): string {
  const value = t(strings, key);
  return value && value !== key ? value : fallback;
}

export function currentTurnLabels(): { prompt: string; response: string } {
  const strings = getLangCache();
  return {
    prompt: label(strings, 'md.prompt', 'Prompt'),
    response: label(strings, 'md.response', 'Response'),
  };
}

export async function loadConversation(filePath: string): Promise<LoadedConversation | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const doc = parseConversationDoc(raw, await conversationAliases());
    return { raw, doc };
  } catch {
    return null;
  }
}

export const withConversationFile = createFileQueue();

type NewTurn = { prompt: string; response: string; meta: TurnMeta };

export function withTurnAdded(raw: string, turn: NewTurn, aliases: ConversationHeadingAliases): string {
  const doc = parseConversationDoc(raw, aliases);
  const { summary, summarizedTurns, ...rest } = doc.thread;
  const holds = (summary === undefined && summarizedTurns === undefined) || readThreadSummary(doc).summary !== '';
  return appendTurn(holds ? raw : writeThreadMeta(raw, rest), turn, currentTurnLabels());
}

export function appendConversationTurn(filePath: string, turn: NewTurn): Promise<void> {
  return withConversationFile(filePath, async () => {
    const raw = await fs.readFile(filePath, 'utf-8');
    await writeFileAtomic(filePath, withTurnAdded(raw, turn, await conversationAliases()));
  });
}

export function updateConversationThread(filePath: string, meta: ThreadMeta): Promise<void> {
  return withConversationFile(filePath, async () => {
    const raw = await fs.readFile(filePath, 'utf-8');
    await writeFileAtomic(filePath, writeThreadMeta(raw, threadAfterSend(threadOf(raw), meta)));
  });
}

const EDITED_RESPONSE_MAX_CHARS = 2_000_000;

export function parseResponseEditRequest(value: unknown): ResponseEditRequest | null {
  if (!value || typeof value !== 'object') return null;
  const { filePath, turnIndex, expected, response, editedAt } = value as Record<string, unknown>;
  if (typeof filePath !== 'string' || !filePath) return null;
  if (typeof turnIndex !== 'number' || !Number.isInteger(turnIndex) || turnIndex < 0) return null;
  if (typeof expected !== 'string' || typeof response !== 'string') return null;
  if (!response.trim() || response.length > EDITED_RESPONSE_MAX_CHARS) return null;
  if (editedAt !== undefined && editedAt !== null
    && (typeof editedAt !== 'string' || Number.isNaN(Date.parse(editedAt)))) return null;
  return {
    filePath,
    turnIndex,
    expected,
    response,
    ...(editedAt === undefined ? {} : { editedAt }),
  };
}

export function editConversationResponse(args: ResponseEditRequest): Promise<ResponseEditResult> {
  return withConversationFile(args.filePath, async (): Promise<ResponseEditResult> => {
    const raw = await fs.readFile(args.filePath, 'utf-8');
    const notionDoc = notionDocParts(raw);
    if (notionDoc) return editNotionDocBody(args, raw, notionDoc.body);
    const aliases = await conversationAliases();
    const doc = parseConversationDoc(raw, aliases);
    const turn = doc.turns[args.turnIndex];
    if (!turn) return { ok: false, reason: 'missing' };
    if (turn.response.trim() !== args.expected.trim()) return { ok: false, reason: 'conflict' };

    const { ed: _previous, ...rest } = turn.meta;
    const editedAt = args.editedAt === undefined ? new Date().toISOString() : args.editedAt;
    const meta: TurnMeta = editedAt ? { ...rest, ed: editedAt } : rest;
    let next = replaceTurnResponse(raw, aliases, args.turnIndex, args.response, meta);
    if (next === null) return { ok: false, reason: 'failed' };

    if ((doc.thread.summarizedTurns ?? 0) > args.turnIndex) {
      const { summary: _summary, summarizedTurns: _covered, ...thread } = doc.thread;
      next = writeThreadMeta(next, thread);
    }
    const versioned = withConversationId(next, newConversationId);
    if (versioned) {
      next = versioned.raw;
      await recordConversationVersion(versioned.id, raw, 'edit');
    }
    await writeFileAtomic(args.filePath, next);
    return { ok: true, content: next };
  });
}

async function editNotionDocBody(args: ResponseEditRequest, raw: string, body: string): Promise<ResponseEditResult> {
  if (args.turnIndex !== 0) return { ok: false, reason: 'missing' };
  if (body.trim() !== args.expected.trim()) return { ok: false, reason: 'conflict' };
  const next = writeNotionDoc(raw, { body: args.response, at: new Date().toISOString() });
  if (next === null) return { ok: false, reason: 'failed' };
  const versioned = withConversationId(next, newConversationId);
  if (versioned) await recordConversationVersion(versioned.id, raw, 'edit');
  const content = versioned?.raw ?? next;
  await writeFileAtomic(args.filePath, content);
  return { ok: true, content };
}

export function setTurnTranslation(args: TurnTranslationRequest): Promise<TurnTranslationResult> {
  return withConversationFile(args.filePath, async (): Promise<TurnTranslationResult> => {
    const raw = await fs.readFile(args.filePath, 'utf-8');
    const aliases = await conversationAliases();
    const turn = parseConversationDoc(raw, aliases).turns[args.turnIndex];
    if (!turn) return { ok: false, reason: 'missing' };
    const visible = typeof turn.meta.lyrics === 'string' && turn.meta.lyrics ? turn.meta.lyrics : turn.response;
    if (visible.trim() !== args.expected.trim()) return { ok: false, reason: 'conflict' };
    const { tr: _previous, ...rest } = turn.meta;
    const next = replaceTurnMeta(raw, aliases, args.turnIndex, args.tr ? { ...rest, tr: args.tr } : rest);
    if (next === null) return { ok: false, reason: 'failed' };
    await writeFileAtomic(args.filePath, next);
    return { ok: true, content: next };
  });
}

export function mergeConversationThread(
  filePath: string,
  patch: Partial<Omit<ThreadMeta, 'v'>>,
): Promise<void> {
  return withConversationFile(filePath, async () => {
    const raw = await fs.readFile(filePath, 'utf-8');
    if (!hasThreadMetaAnchor(raw)) return;
    const current = parseConversationDoc(raw, await conversationAliases()).thread;
    await writeFileAtomic(filePath, writeThreadMeta(raw, { ...current, ...patch, v: 1 }));
  });
}

export function commitConversationTurn(args: {
  filePath: string;
  turn: NewTurn;
  thread: ThreadMeta;
}): Promise<void> {
  return withConversationFile(args.filePath, async () => {
    const raw = await fs.readFile(args.filePath, 'utf-8');
    const withTurn = withTurnAdded(raw, args.turn, await conversationAliases());
    await writeFileAtomic(args.filePath, writeThreadMeta(withTurn, threadAfterSend(threadOf(raw), args.thread)));
  });
}
