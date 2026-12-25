import { MEMORY_NOTE_KEYS } from '../../shared/userMemory';
import type { MemoryNote, UserMemorySource } from '../../shared/userMemory';
import { sendLog } from '../helpers';
import { parseMemoryReply } from './memoryProtocol';
import { admitMemoryOps, memoryAccess, withTidyReview } from './memoryRules';
import type { MemoryAccess, MemoryAccessContext } from './memoryRules';
import { applyMemoryOps } from './memoryState';
import type { UserMemoryState } from './memoryState';
import { updateUserMemory } from './memoryStore';

export interface SettleMemoryContext {
  access: MemoryAccess;
  currentContext?: (state: UserMemoryState) => MemoryAccessContext;
  source: UserMemorySource;
  tainted: boolean;
  userText: string;
  answers?: () => Promise<readonly string[]>;
  conversation?: string;
  logPrefix?: string;
  emptyReply?: (notes: readonly MemoryNote[]) => string;
}

export interface SettledReply {
  text: string;
  notes: MemoryNote[];
}

export async function settleMemoryReply(reply: string, ctx: SettleMemoryContext): Promise<SettledReply> {
  const parsed = parseMemoryReply(reply);
  if (ctx.access !== 'readWrite') {
    if (parsed.ops.length > 0) sendLog(`${ctx.logPrefix ?? '[Memory]'} 🧠 ${parsed.ops.length} memory line(s) ignored — memory is not writable here`);
    return { text: parsed.cleaned, notes: [] };
  }
  const ops = withTidyReview(parsed.ops, ctx.userText);
  if (ops.length === 0) return { text: parsed.cleaned, notes: [] };
  const prefix = ctx.logPrefix ?? '[Memory]';
  const reasons: string[] = [];
  const answers = ops.some((op) => op.kind === 'add' || op.kind === 'update') ? await ctx.answers?.() : undefined;
  const admitted = admitMemoryOps(ops, { tainted: ctx.tainted, userText: ctx.userText, answers, onDrop: (reason) => reasons.push(reason) });
  if (admitted.blocked > 0) {
    const outside = ctx.tainted ? ' — this turn read outside content' : '';
    sendLog(`${prefix} 🧠 ${admitted.blocked} memory change(s) dropped, not asked for by the user${outside} (${reasons.join('; ')})`);
  }
  if (admitted.ops.length === 0) return { text: parsed.cleaned, notes: [] };

  let notes: MemoryNote[] = [];
  let revoked = false;
  try {
    await updateUserMemory((state) => {
      if (!state.enabled) return null;
      if (ctx.currentContext && memoryAccess(state.enabled, ctx.currentContext(state)) !== 'readWrite') {
        revoked = true;
        return null;
      }
      const applied = applyMemoryOps(state, admitted.ops, {
        source: ctx.source,
        now: new Date().toISOString(),
        ...(ctx.conversation ? { conversation: ctx.conversation } : {}),
      });
      notes = applied.notes;
      return applied.state === state ? null : { state: applied.state, result: applied.notes };
    });
  } catch (err: unknown) {
    sendLog(`${prefix} ⚠️ memory update failed: ${err instanceof Error ? err.message : String(err)}`);
    return { text: parsed.cleaned, notes: [] };
  }
  if (revoked) {
    sendLog(`${prefix} 🧠 ${admitted.ops.length} memory change(s) dropped — this account lost its memory access while the answer was pending`);
    return { text: parsed.cleaned, notes: [] };
  }
  if (notes.length > 0) {
    sendLog(`${prefix} 🧠 memory: ${notes.map((note) => `${note.op}${note.id ? ` ${note.id}` : ''}`).join(', ')}`);
  }
  const text = parsed.cleaned || (notes.length > 0 && ctx.emptyReply ? ctx.emptyReply(notes) : parsed.cleaned);
  return { text, notes };
}

export function memoryOnlyReply(
  notes: readonly MemoryNote[],
  translate: (key: string) => string,
): string {
  return translate(notes.every((note) => note.op === 'full') ? 'memory.reply.full' : 'memory.reply.done');
}

export function formatMemoryNotes(
  notes: readonly MemoryNote[],
  translate: (key: string, vars: Record<string, string>) => string,
): string {
  return notes
    .map((note) => `🧠 ${translate(note.op === 'review' ? 'memory.note.review.bot' : MEMORY_NOTE_KEYS[note.op], { text: note.text })}`)
    .join('\n');
}

export function withMemoryNotes(
  text: string,
  notes: readonly MemoryNote[],
  translate: (key: string, vars: Record<string, string>) => string,
): string {
  if (notes.length === 0) return text;
  return `${text}\n\n${formatMemoryNotes(notes, translate)}`;
}
