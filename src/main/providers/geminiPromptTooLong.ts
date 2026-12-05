import { geminiPromptCap } from './geminiSignInState';

export const GEMINI_PROMPT_TOO_LONG = 'GEMINI_PROMPT_TOO_LONG';

export function geminiPromptTooLongMessage(limit: number, size: number): string {
  return `${GEMINI_PROMPT_TOO_LONG}: Gemini keeps only ${limit} of ${size} characters; the end of the prompt is missing, so it was not sent`;
}

const TOO_LONG_RE = new RegExp(`${GEMINI_PROMPT_TOO_LONG}: Gemini keeps only (\\d+) of (\\d+) characters`);

export function parseGeminiPromptTooLong(raw: string): { limit: number; size: number } | null {
  const match = TOO_LONG_RE.exec(raw);
  if (!match) return null;
  return { limit: Number(match[1]), size: Number(match[2]) };
}

export function geminiCapFellSince(capBefore: number, err: unknown): boolean {
  const refused = parseGeminiPromptTooLong(err instanceof Error ? err.message : String(err));
  return refused !== null && geminiPromptCap() < capBefore;
}

export async function resendIfGeminiCapFell<T>(send: () => Promise<T>, onResend?: (cap: number) => void): Promise<T> {
  const capBefore = geminiPromptCap();
  try {
    return await send();
  } catch (err) {
    if (!geminiCapFellSince(capBefore, err)) throw err;
    onResend?.(geminiPromptCap());
    return send();
  }
}
