import type { ConversationTurn } from './conversationDoc';

function timeOf(value: unknown): number {
  return typeof value === 'string' ? Date.parse(value) : Number.NaN;
}

export function editedAt(turn: ConversationTurn): string | null {
  const value: unknown = turn.meta.ed;
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

export function unsentEditedTurns(turns: readonly ConversationTurn[]): number[] {
  const latest = timeOf(turns.at(-1)?.meta.t);
  return turns.flatMap((turn, index) => {
    const edited = timeOf(editedAt(turn));
    if (Number.isNaN(edited)) return [];
    return Number.isNaN(latest) || edited > latest ? [index] : [];
  });
}
