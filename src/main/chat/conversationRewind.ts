import * as fs from 'node:fs/promises';
import { parseConversationDoc, truncateTurnsFrom, withConversationTitle, writeThreadMeta } from '../../shared/conversationDoc';
import { cleanTitle } from '../../shared/conversationTitle';
import type { ThreadMeta } from '../../shared/conversationDoc';
import type { PromptRewindRequest, PromptRewindResult } from '../../shared/types';
import { withConversationId } from '../../shared/conversationHistory';
import { notionDocParts } from '../../shared/notion/notionDoc';
import { writeFileAtomic } from '../atomicWrite';
import { newConversationId, recordConversationVersion } from '../history/conversationHistory';
import { conversationAliases, withConversationFile } from './conversationStore';

export function parsePromptRewindRequest(value: unknown): PromptRewindRequest | null {
  if (!value || typeof value !== 'object') return null;
  const { filePath, turnIndex, expected, text } = value as Record<string, unknown>;
  if (typeof filePath !== 'string' || !filePath) return null;
  if (typeof turnIndex !== 'number' || !Number.isInteger(turnIndex) || turnIndex < 0) return null;
  if (typeof expected !== 'string' || typeof text !== 'string') return null;
  return { filePath, turnIndex, expected, text };
}

function withRestartedTitle(raw: string, turnIndex: number, text: string): string {
  if (turnIndex !== 0) return raw;
  return withConversationTitle(raw, cleanTitle(text) || 'Untitled') ?? raw;
}

export function threadAfterRewind(thread: ThreadMeta, keptTurns: number): ThreadMeta {
  const { threadUrl: _url, threadTurns: _turns, threadAt: _at, summary, summarizedTurns, ...rest } = thread;
  const summaryStays = summary !== undefined && (summarizedTurns ?? 0) <= keptTurns;
  return {
    ...rest,
    ...(summaryStays ? { summary, ...(summarizedTurns !== undefined ? { summarizedTurns } : {}) } : {}),
    v: 1,
  };
}

export function rewindConversation(args: PromptRewindRequest): Promise<PromptRewindResult> {
  return withConversationFile(args.filePath, async (): Promise<PromptRewindResult> => {
    const raw = await fs.readFile(args.filePath, 'utf-8');
    if (notionDocParts(raw)) return { ok: false, reason: 'failed' };
    const aliases = await conversationAliases();
    const doc = parseConversationDoc(raw, aliases);
    const turn = doc.turns[args.turnIndex];
    if (!turn) return { ok: false, reason: 'missing' };
    if (turn.prompt.trim() !== args.expected.trim()) return { ok: false, reason: 'conflict' };

    const cut = truncateTurnsFrom(raw, aliases, args.turnIndex);
    if (cut === null) return { ok: false, reason: 'failed' };
    const versioned = withConversationId(writeThreadMeta(
      withRestartedTitle(cut, args.turnIndex, args.text),
      threadAfterRewind(doc.thread, args.turnIndex),
    ), newConversationId);
    if (!versioned) return { ok: false, reason: 'failed' };
    const kept = await recordConversationVersion(versioned.id, raw, 'edit');
    if (kept === 'skipped' || kept === 'failed') return { ok: false, reason: 'failed' };
    await writeFileAtomic(args.filePath, versioned.raw);
    return { ok: true, content: versioned.raw };
  });
}
