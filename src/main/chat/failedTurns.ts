import * as fs from 'node:fs/promises';
import {
  appendTurn,
  attachmentMetaNames,
  isFailedTurn,
  parseConversationDoc,
  removeTurnAt,
  writeThreadMeta,
} from '../../shared/conversationDoc';
import type { ConversationHeadingAliases, ConversationTurn, TurnMeta } from '../../shared/conversationDoc';
import type { FailedTurnDropRequest, FailedTurnDropResult } from '../../shared/types';
import { writeFileAtomic } from '../atomicWrite';
import { resolveConversationPath } from '../conversationIndex';
import { sendLog } from '../helpers';
import { isInsideOutputDir } from '../outputPaths';
import { conversationAliases, currentTurnLabels, withConversationFile } from './conversationStore';
import { keptAttachmentPaths } from './turnAttachments';

export interface FailedSend {
  conversationPath?: string;
  conversationId?: string;
  prompt: string;
  error: string;
  attachments?: readonly string[];
  runId?: string;
  command?: string;
  needsDownloadTools?: boolean;
  again?: boolean;
}

function withoutFailedTurns(
  raw: string,
  aliases: ConversationHeadingAliases,
  matches: (turn: ConversationTurn, index: number) => boolean,
): string {
  const doc = parseConversationDoc(raw, aliases);
  const summarized = doc.thread.summarizedTurns;
  let covered = summarized ?? 0;
  let next = raw;
  for (let index = doc.turns.length - 1; index >= 0; index--) {
    const turn = doc.turns[index];
    if (!isFailedTurn(turn) || !matches(turn, index)) continue;
    const cut = removeTurnAt(next, aliases, index);
    if (cut === null) continue;
    next = cut;
    if (index < covered) covered -= 1;
  }
  if (summarized === undefined || covered === summarized) return next;
  return writeThreadMeta(next, { ...doc.thread, summarizedTurns: covered });
}

async function conversationFile(ref: { path: string; id?: string | undefined }): Promise<string | null> {
  const found = await resolveConversationPath(ref);
  return found && await isInsideOutputDir(found) ? found : null;
}

export interface KeptQuestion {
  file: string;
  prompt: string;
  error: string;
  at: string;
}

export async function keepFailedTurn(send: FailedSend): Promise<string | null> {
  return (await keepFailedQuestion(send))?.file ?? null;
}

export async function keepFailedQuestion(send: FailedSend): Promise<KeptQuestion | null> {
  const prompt = send.prompt.trim();
  if (!send.conversationPath || !prompt) return null;
  try {
    const target = await conversationFile({ path: send.conversationPath, id: send.conversationId });
    if (!target) throw new Error('no such conversation under outputs');
    const attachments = [...(send.attachments ?? [])].filter(Boolean);
    const names = attachmentMetaNames(attachments);
    const files = names.length > 0 ? await keptAttachmentPaths(attachments, false) : [];
    const at = new Date().toISOString();
    const error = send.error.trim();
    const meta: TurnMeta = {
      t: at,
      err: error,
      ...(send.command ? { c: send.command } : {}),
      ...(names.length > 0 ? { a: names, af: files } : {}),
      ...(send.runId ? { r: send.runId } : {}),
      ...(send.needsDownloadTools ? { dt: 1 as const } : {}),
    };
    const { runId } = send;
    let asked = prompt;
    await withConversationFile(target, async () => {
      const raw = await fs.readFile(target, 'utf-8');
      const aliases = await conversationAliases();
      const ofRun = (turn: ConversationTurn): boolean => runId !== undefined && turn.meta.r === runId;
      const earlier = send.again
        ? parseConversationDoc(raw, aliases).turns.filter((turn) => isFailedTurn(turn) && ofRun(turn)).at(-1)
        : undefined;
      const turn = earlier
        ? { prompt: earlier.prompt, response: '', meta: { ...earlier.meta, t: at, err: error } }
        : { prompt, response: '', meta };
      const base = runId ? withoutFailedTurns(raw, aliases, ofRun) : raw;
      const next = appendTurn(base, turn, currentTurnLabels());
      asked = parseConversationDoc(next, aliases).turns.at(-1)?.prompt ?? turn.prompt;
      await writeFileAtomic(target, next);
    });
    return { file: target, prompt: asked, error, at };
  } catch (err: unknown) {
    sendLog(`⚠️ Could not keep the unanswered question in its conversation (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
}

async function dropFailedTurns(
  conversationPath: string,
  matches: (turn: ConversationTurn, index: number) => boolean,
): Promise<boolean> {
  try {
    const target = await conversationFile({ path: conversationPath });
    if (!target) return false;
    return await withConversationFile(target, async () => {
      const raw = await fs.readFile(target, 'utf-8');
      const next = withoutFailedTurns(raw, await conversationAliases(), matches);
      if (next === raw) return false;
      await writeFileAtomic(target, next);
      return true;
    });
  } catch {
    return false;
  }
}

export function dropFailedTurnsOfRun(conversationPath: string, runId: string): Promise<boolean> {
  return dropFailedTurns(conversationPath, (turn) => turn.meta.r === runId);
}

function isKeptTurn(turn: ConversationTurn, kept: KeptQuestion): boolean {
  return turn.meta.t === kept.at && turn.meta.err === kept.error && turn.prompt.trim() === kept.prompt.trim();
}

export async function dropKeptQuestion(kept: KeptQuestion): Promise<'dropped' | 'missing' | 'failed'> {
  try {
    const target = await conversationFile({ path: kept.file });
    if (!target) return 'missing';
    return await withConversationFile(target, async () => {
      const raw = await fs.readFile(target, 'utf-8');
      let taken = false;
      const next = withoutFailedTurns(raw, await conversationAliases(), (turn) => {
        if (taken || !isKeptTurn(turn, kept)) return false;
        taken = true;
        return true;
      });
      if (next === raw) return 'missing';
      await writeFileAtomic(target, next);
      return 'dropped';
    });
  } catch {
    return 'failed';
  }
}

const keptBySend = new WeakMap<object, Promise<KeptQuestion | null>>();
const answering = new WeakSet<object>();

export function noteKeptFailure(send: object, kept: Promise<KeptQuestion | null>): void {
  keptBySend.set(send, kept);
}

export async function retractKeptFailure(send: object): Promise<boolean> {
  const kept = await keptBySend.get(send);
  keptBySend.delete(send);
  if (kept && await dropKeptQuestion(kept) === 'missing') return false;
  answering.add(send);
  return true;
}

export function isBeingAnswered(send: object): boolean {
  return answering.has(send);
}

export async function keptQuestionGone(send: object): Promise<boolean> {
  const kept = await keptBySend.get(send);
  if (!kept) return false;
  try {
    const target = await conversationFile({ path: kept.file });
    if (!target) return true;
    const { turns } = parseConversationDoc(await fs.readFile(target, 'utf-8'), await conversationAliases());
    return !turns.some((turn) => isFailedTurn(turn) && isKeptTurn(turn, kept));
  } catch {
    return false;
  }
}

const answerWrites = new Set<Promise<void>>();

export async function writeAnswerOf<T>(send: object, write: () => Promise<T>): Promise<T | null> {
  let done = (): void => {};
  const writing = new Promise<void>((resolve) => {
    done = resolve;
  });
  answerWrites.add(writing);
  try {
    if (!await retractKeptFailure(send)) return null;
    return await write();
  } finally {
    answerWrites.delete(writing);
    done();
  }
}

export function answersBeingWritten(): Promise<void> | null {
  if (answerWrites.size === 0) return null;
  return (async () => {
    while (answerWrites.size > 0) await Promise.allSettled([...answerWrites]);
  })();
}

export function parseFailedTurnDropRequest(value: unknown): FailedTurnDropRequest | null {
  if (!value || typeof value !== 'object') return null;
  const { filePath, turnIndex, expected } = value as Record<string, unknown>;
  if (typeof filePath !== 'string' || !filePath) return null;
  if (typeof turnIndex !== 'number' || !Number.isInteger(turnIndex) || turnIndex < 0) return null;
  if (typeof expected !== 'string') return null;
  return { filePath, turnIndex, expected };
}

export function dropFailedTurn(args: FailedTurnDropRequest): Promise<FailedTurnDropResult> {
  return withConversationFile(args.filePath, async (): Promise<FailedTurnDropResult> => {
    const raw = await fs.readFile(args.filePath, 'utf-8');
    const aliases = await conversationAliases();
    const turn = parseConversationDoc(raw, aliases).turns[args.turnIndex];
    if (!turn) return { ok: false, reason: 'missing' };
    if (!isFailedTurn(turn) || turn.prompt.trim() !== args.expected.trim()) return { ok: false, reason: 'conflict' };
    const next = withoutFailedTurns(raw, aliases, (_turn, index) => index === args.turnIndex);
    if (next === raw) return { ok: false, reason: 'failed' };
    await writeFileAtomic(args.filePath, next);
    return { ok: true, content: next };
  });
}
