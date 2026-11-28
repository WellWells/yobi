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
  /**
   * Who is asking, worked out again from the memory file and the pairing as they are at the
   * moment of writing. A bot answer can take minutes; an account unpaired or unmarked as "me" in
   * that time must not change the memory through it. Absent where nothing can be revoked mid-turn.
   */
  currentContext?: (state: UserMemoryState) => MemoryAccessContext;
  source: UserMemorySource;
  /** This turn read an attachment, a fetched page or a tool result. */
  tainted: boolean;
  /** What the user typed for this turn, for the explicit-intent check. */
  userText: string;
  /** File name of the conversation the answer lands in. */
  conversation?: string;
  logPrefix?: string;
  /**
   * What to say when the reply was nothing but memory lines. Without it the answer comes out empty
   * — which /agent reports as a failure although the change it made has landed.
   */
  emptyReply?: (notes: readonly MemoryNote[]) => string;
}

export interface SettledReply {
  text: string;
  notes: MemoryNote[];
}

/**
 * Takes the memory lines off a reply and applies the ones this turn may make. The lines are removed
 * whatever happens to them — the user must never see the machinery — but they only change the
 * memory on a surface that may write it and past the taint check. A failure here never fails the
 * answer: the reply is delivered without its notes and the log says why.
 */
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
  const admitted = admitMemoryOps(ops, { tainted: ctx.tainted, userText: ctx.userText, onDrop: (reason) => reasons.push(reason) });
  if (admitted.blocked > 0) {
    const why = reasons.length > 0 ? ` (${reasons.join('; ')})` : '';
    sendLog(`${prefix} 🧠 ${admitted.blocked} memory change(s) dropped — this turn read outside content and the user did not ask for that kind of memory change${why}`);
  }
  if (admitted.ops.length === 0) return { text: parsed.cleaned, notes: [] };

  let notes: MemoryNote[] = [];
  let revoked = false;
  try {
    await updateUserMemory((state) => {
      if (!state.enabled) return null;
      // Checked inside the write, against the state it writes, so nothing slips in between.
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

/** The whole reply when a model answered with memory lines alone: a plain "done", or that it did not fit. */
export function memoryOnlyReply(
  notes: readonly MemoryNote[],
  translate: (key: string) => string,
): string {
  return translate(notes.every((note) => note.op === 'full') ? 'memory.reply.full' : 'memory.reply.done');
}

/**
 * The same notes as the chat shows under a reply, as plain lines for a bot message. A review has
 * no button to press in a bot chat, so its line says where to go instead.
 */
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
