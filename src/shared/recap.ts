import type { ConversationDoc, ConversationTurn } from './conversationDoc';

export const RECAP_MAX_CHARS = 300;
const RESULT_MAX_CHARS = 150;

export interface RecapView {
  text: string;
  lines: string[];
  at: string;
  behind?: number;
}

export function cleanRecap(raw: string, max = RECAP_MAX_CHARS): string {
  const chars = [...raw.replace(/\s+/g, ' ').trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('');
}

function readRecap(turn: ConversationTurn): string | null {
  const rc: unknown = turn.meta.rc;
  return typeof rc === 'string' ? rc.trim() : null;
}

export function recapWithResult(recap: string, result: string): string {
  const ending = cleanRecap(result, RESULT_MAX_CHARS);
  if (!ending) return cleanRecap(recap);
  return `${cleanRecap(recap, RECAP_MAX_CHARS - [...ending].length - 1)} ${ending}`;
}

function leftOneOut({ meta, response }: ConversationTurn): boolean {
  return !meta.c && !meta.sh && !meta.err && response.trim() !== '';
}

export function currentRecap(doc: Pick<ConversationDoc, 'turns'>): RecapView | null {
  let behind = 0;
  for (let index = doc.turns.length - 1; index >= 0; index -= 1) {
    const turn = doc.turns[index];
    const recap = readRecap(turn);
    if (recap === '') return null;
    if (recap) return { text: recap, lines: [recap], at: turn.meta.t ?? '', ...(behind > 0 ? { behind } : {}) };
    if (leftOneOut(turn)) behind += 1;
  }
  return null;
}
