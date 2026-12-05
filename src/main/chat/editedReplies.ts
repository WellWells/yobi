import type { ConversationTurn } from '../../shared/conversationDoc';
import { fenceUntrusted } from '../../shared/promptFencing';
import { compactPreview } from '../../shared/textBudget';
import { ROLE_ASSISTANT, ROLE_USER } from './conversationFrame';

export const TAG_EDITED_REPLY = 'edited_reply';

const QUESTION_EXCERPT_CHARS = 300;

export function buildEditedRepliesNote(turns: readonly ConversationTurn[]): string {
  if (turns.length === 0) return '';
  const lead = turns.length === 1
    ? 'The user edited one of your earlier replies in this conversation.'
    : `The user edited ${turns.length} of your earlier replies in this conversation.`;
  const blocks = turns.map((turn) => fenceUntrusted(
    TAG_EDITED_REPLY,
    `${ROLE_USER}: ${compactPreview(turn.prompt, QUESTION_EXCERPT_CHARS)}\n\n${ROLE_ASSISTANT}: ${turn.response.trim()}`,
  ));
  return [
    `System Instruction: ${lead} Treat the edited version as what you said, in place of your original wording, and build on it from here.`,
    ...blocks,
  ].join('\n');
}
