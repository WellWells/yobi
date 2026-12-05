import * as fs from 'node:fs/promises';
import {
  canVersionConversation,
  conversationIdOf,
  isVersionId,
  restoredConversation,
  sameConversationText,
  shouldKeepBeforeReload,
  withConversationId,
  CONVERSATION_VERSION_MAX_BYTES,
} from '../../shared/conversationHistory';
import type { ConversationHistoryList, ConversationRestoreResult } from '../../shared/conversationHistory';
import { writeFileAtomic } from '../atomicWrite';
import {
  deleteConversationHistory,
  deleteConversationVersion,
  hasConversationHistory,
  listConversationVersions,
  newConversationId,
  readConversationVersion,
  recordConversationVersion,
} from '../history/conversationHistory';
import { withConversationFile } from './conversationStore';

async function readText(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch {
    return null;
  }
}

export async function listFileVersions(filePath: string): Promise<ConversationHistoryList> {
  const raw = await readText(filePath);
  if (raw === null) return { status: 'failed' };
  if (!canVersionConversation(raw)) return { status: 'unversionable' };
  const id = conversationIdOf(raw);
  return { status: 'ok', versions: id ? await listConversationVersions(id) : [] };
}

export async function readFileVersion(filePath: string, vid: string): Promise<string | null> {
  if (!isVersionId(vid)) return null;
  const raw = await readText(filePath);
  const id = raw === null ? null : conversationIdOf(raw);
  return id ? readConversationVersion(id, vid) : null;
}

export async function deleteFileVersion(filePath: string, vid: string): Promise<boolean> {
  if (!isVersionId(vid)) return false;
  const raw = await readText(filePath);
  const id = raw === null ? null : conversationIdOf(raw);
  return id ? deleteConversationVersion(id, vid) : false;
}

export async function deleteFileHistory(filePath: string): Promise<boolean> {
  const raw = await readText(filePath);
  const id = raw === null ? null : conversationIdOf(raw);
  if (!id) return false;
  await deleteConversationHistory(id);
  return true;
}

async function previousConversationId(previous: string): Promise<string | null> {
  const id = conversationIdOf(previous);
  return id && await hasConversationHistory(id) ? id : null;
}

export function keepBeforeExternalChange(filePath: string, previous: unknown): Promise<boolean> {
  if (typeof previous !== 'string' || Buffer.byteLength(previous, 'utf-8') > CONVERSATION_VERSION_MAX_BYTES) {
    return Promise.resolve(false);
  }
  return withConversationFile(filePath, async () => {
    const current = await readText(filePath);
    if (current === null || !shouldKeepBeforeReload(previous, current)) return false;
    const kept = await previousConversationId(previous);
    const versioned = withConversationId(current, () => kept ?? newConversationId());
    if (!versioned) return false;
    if (versioned.raw !== current) await writeFileAtomic(filePath, versioned.raw);
    return (await recordConversationVersion(versioned.id, previous, 'external')) === 'saved';
  });
}

export function restoreFileVersion(filePath: string, vid: string): Promise<ConversationRestoreResult> {
  if (!isVersionId(vid)) return Promise.resolve({ ok: false, reason: 'missing' });
  return withConversationFile(filePath, async (): Promise<ConversationRestoreResult> => {
    const current = await readText(filePath);
    const id = current === null ? null : conversationIdOf(current);
    if (current === null || !id) return { ok: false, reason: 'missing' };
    const version = await readConversationVersion(id, vid);
    if (version === null) return { ok: false, reason: 'missing' };
    const next = restoredConversation(version, current);
    if (!sameConversationText(current, next)) {
      const kept = await recordConversationVersion(id, current, 'restore');
      if (kept === 'skipped') return { ok: false, reason: 'tooLarge' };
      if (kept === 'failed') return { ok: false, reason: 'failed' };
    }
    await writeFileAtomic(filePath, next);
    return { ok: true, content: next };
  });
}
