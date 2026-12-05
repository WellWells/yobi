export const GEMINI_SIGNED_OUT_PROMPT_CAP = 32_000;
export const GEMINI_SIGNED_IN_PROMPT_CAP = 100_000;

let cookieSignedIn = false;
let pageSignedOut = false;
let composerCutAt: number | null = null;
let generation = 0;
let cookieReader: (() => Promise<boolean>) | null = null;

export function geminiPromptCap(): number {
  const base = cookieSignedIn && !pageSignedOut ? GEMINI_SIGNED_IN_PROMPT_CAP : GEMINI_SIGNED_OUT_PROMPT_CAP;
  return composerCutAt === null ? base : Math.min(base, composerCutAt);
}

function capChanged(change: () => void): boolean {
  const before = geminiPromptCap();
  change();
  return geminiPromptCap() !== before;
}

export function setGeminiCookieReader(read: () => Promise<boolean>): void {
  cookieReader = read;
}

export async function refreshGeminiSignIn(): Promise<void> {
  const read = cookieReader;
  if (!read) return;
  const started = generation;
  let signedIn = false;
  try {
    signedIn = await read();
  } catch {
    signedIn = false;
  }
  if (generation !== started) return;
  noteGeminiCookieRead(signedIn);
}

export function noteGeminiCookieRead(signedIn: boolean): boolean {
  return capChanged(() => {
    if (signedIn && !cookieSignedIn) {
      pageSignedOut = false;
      composerCutAt = null;
    }
    cookieSignedIn = signedIn;
  });
}

export function noteGeminiSessionChanged(signedIn: boolean): boolean {
  return capChanged(() => {
    generation++;
    cookieSignedIn = signedIn;
    pageSignedOut = false;
    composerCutAt = null;
  });
}

export function noteGeminiPageSignIn(signedIn: boolean): boolean {
  const changed = capChanged(() => {
    if (signedIn && pageSignedOut) composerCutAt = null;
    pageSignedOut = !signedIn;
  });
  if (signedIn && !cookieSignedIn) void refreshGeminiSignIn();
  return changed;
}

export function noteGeminiComposerCut(kept: number): boolean {
  return capChanged(() => {
    const floor = Math.max(GEMINI_SIGNED_OUT_PROMPT_CAP, kept);
    composerCutAt = Math.min(composerCutAt ?? Number.POSITIVE_INFINITY, floor);
  });
}

export function resetGeminiSignInState(): void {
  cookieSignedIn = false;
  pageSignedOut = false;
  composerCutAt = null;
  generation = 0;
  cookieReader = null;
}
