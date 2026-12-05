export type ConversationBusyReason =
  | 'sending'
  | 'search'
  | 'agent'
  | 'flowCommand'
  | 'translating'
  | 'notion';

export interface ConversationMove {
  from: string;
  to: string;
}

export type ConversationMoveOutcome =
  | { from: string; status: 'moved'; to: string }
  | { from: string; status: 'unchanged' }
  | { from: string; status: 'busy'; reason: ConversationBusyReason }
  | { from: string; status: 'missing' }
  | { from: string; status: 'invalid' }
  | { from: string; status: 'failed'; error: string };

export interface ConversationMoveResult {
  outcomes: ConversationMoveOutcome[];
  error?: 'invalidTarget';
}

export interface ConversationMovedEvent {
  moves: ConversationMove[];
}

export function conversationMoveKey(filePath: string): string {
  return filePath.replace(/\\/g, '/').toLowerCase();
}

export function movedPathFor(moves: readonly ConversationMove[], filePath: string | null | undefined): string | null {
  if (!filePath) return null;
  const key = conversationMoveKey(filePath);
  return moves.find((move) => conversationMoveKey(move.from) === key)?.to ?? null;
}

export function baseNameOf(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] ?? filePath;
}
