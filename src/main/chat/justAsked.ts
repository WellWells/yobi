import { loadConversation } from './conversationStore';

const CLOSING_CHARS = 200;
const ADDRESS = /https?:\/\/[^\s)）」』]+/gi;
const QUESTION = /[^。.!！?？\n]*[?？]/g;
const OFFER = /[還还]有(?:什麼|什么|其他|別的|别的|任何|的)*(?:問題|问题|疑問|疑问|需要|想(?:問|问|查|知道|了解|瞭解))|需要我|要我|(?:可以|能)[幫帮]你|(?<![a-z])(?:(?:any|some)thing\s+else|any\s+(?:other|more|further)\s+questions?|(?:shall|should|can|may)\s+i|(?:like|want|need)\s+me\s+to|help\s+(?:you\s+)?with)(?![a-z])/i;

export function endsByAsking(answer: string): boolean {
  const questions = answer.replace(ADDRESS, ' ').trimEnd().slice(-CLOSING_CHARS).match(QUESTION) ?? [];
  return questions.some((question) => !OFFER.test(question));
}

export async function yobiJustAsked(conversationPath: string | null | undefined): Promise<boolean> {
  if (!conversationPath) return false;
  try {
    const turns = (await loadConversation(conversationPath))?.doc.turns ?? [];
    const answer = [...turns].reverse().find((turn) => turn.response.trim())?.response.trim() ?? '';
    return endsByAsking(answer);
  } catch {
    return false;
  }
}
