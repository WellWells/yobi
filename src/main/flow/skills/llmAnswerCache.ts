import { createHash } from 'node:crypto';

const ANSWER_TTL_MS = 6 * 60 * 60_000;
const MAX_ANSWERS = 100;

interface CachedAnswer {
  answer: string;
  expiresAt: number;
}

const answers = new Map<string, CachedAnswer>();

export function llmAnswerKey(providerUrl: string, prompt: string, imageUrls: string): string {
  return createHash('sha256').update(JSON.stringify([providerUrl, prompt, imageUrls])).digest('hex');
}

export function cachedLlmAnswer(key: string, now = Date.now()): string | null {
  const hit = answers.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= now) {
    answers.delete(key);
    return null;
  }
  answers.delete(key);
  answers.set(key, hit);
  return hit.answer;
}

export function rememberLlmAnswer(key: string, answer: string, now = Date.now()): void {
  if (!answer.trim()) return;
  answers.delete(key);
  answers.set(key, { answer, expiresAt: now + ANSWER_TTL_MS });
  while (answers.size > MAX_ANSWERS) {
    const oldest = answers.keys().next().value;
    if (oldest === undefined) break;
    answers.delete(oldest);
  }
}

export function clearLlmAnswers(): void {
  answers.clear();
}
