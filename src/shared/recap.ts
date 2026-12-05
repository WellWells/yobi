import type { ConversationDoc, ConversationTurn } from './conversationDoc';

export const RECAP_MAX_CHARS = 300;

export interface RecapView {
  text: string;
  lines: string[];
  at: string;
}

export function cleanRecap(raw: string, max = RECAP_MAX_CHARS): string {
  const chars = [...raw.replace(/\s+/g, ' ').trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('');
}

function readRecap(turn: ConversationTurn): string | null {
  const rc: unknown = turn.meta.rc;
  return typeof rc === 'string' ? rc.trim() : null;
}

export function currentRecap(doc: Pick<ConversationDoc, 'turns'>): RecapView | null {
  for (let index = doc.turns.length - 1; index >= 0; index -= 1) {
    const turn = doc.turns[index];
    const recap = readRecap(turn);
    if (recap === '') return null;
    if (recap) return { text: recap, lines: [recap], at: turn.meta.t ?? '' };
  }
  return null;
}
