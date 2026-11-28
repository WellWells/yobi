import type { BrowserWindow } from 'electron';
import { runGeminiAutomation } from './gemini';
import { runPerplexityAutomation } from './perplexity';
import { isPerplexityVisitorSpent } from './perplexityVisitor';
import { isChatgptLoginRequiredError, runChatgptAutomation } from './chatgpt';
import { runClaudeAutomation } from './claude';
import { isClaudeLoginRequiredError } from './claudeSession';
import { runDeepseekAutomation } from './deepseek';
import { isDeepseekLoginRequiredError } from './deepseekSession';
import { getByokLabel } from './byokClient';
import { ensureOnPage, extractThreadUrl, isSamePage, PAGE_REUSE, waitForThreadSettled } from './pageReuse';
import { supportsTemporaryChat, temporaryChatUrl } from './temporaryChat';
import type { GeneratedImage, ProviderRunResult } from './generatedImages';
import { promptPolicyFor } from './promptPolicy';
import { geminiPromptTooLongMessage } from './geminiPromptTooLong';
import { config } from '../config';
import { meterText } from '../tokenMeter';
import { meterLlmRequest } from '../llmMeter';
import { PROVIDER_LABELS, isByokTargetUrl, migrateRemovedTargetUrl, providerFromUrl } from '../../shared/types';
import type { Provider } from '../../shared/types';
import { utf8Len, truncateToBytes, charsPlusBreaks, truncateToCharsPlusBreaks } from '../../shared/textBudget';

export type { Provider };
export { extractThreadUrl };

const PROVIDER_RUNNER: Record<
  Provider,
  (
    workerWin: BrowserWindow,
    prompt: string,
    timeoutMs: number,
    targetUrl: string,
    attachments?: string[],
    wantTitle?: boolean,
    continuingThread?: boolean,
    temporary?: boolean,
  ) => Promise<ProviderRunResult>
> = {
  gemini: runGeminiAutomation,
  perplexity: runPerplexityAutomation,
  chatgpt: runChatgptAutomation,
  claude: runClaudeAutomation,
  deepseek: runDeepseekAutomation,
};

export { PROVIDER_PROMPT_POLICIES, promptPolicyFor } from './promptPolicy';
export type { ProviderPromptPolicy } from './promptPolicy';

export interface PreparedPromptInfo {
  provider: Provider;
  prompt: string;
  originalLength: number;
  finalLength: number;
  capLabel: string | null;
  removedBlankLines: boolean;
  truncated: boolean;
}

function removeBlankLines(input: string): { text: string; removed: boolean } {
  const normalized = input.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const filtered = lines.filter((line) => line.trim().length > 0);
  return {
    text: filtered.join('\n'),
    removed: filtered.length !== lines.length,
  };
}

export function detectProvider(url: string): Provider {
  return providerFromUrl(url);
}

export function getProviderLabel(url: string): string {
  if (isByokTargetUrl(url)) return getByokLabel(url);
  return PROVIDER_LABELS[detectProvider(url)];
}

/**
 * Blank lines dropped, then cut to the provider's cap. `refuseCut` is for senders whose prompt ends
 * with the user's own words: on Gemini an over-cap prompt is refused instead of losing its tail
 * (the other providers keep today's cut).
 */
export function preparePromptForProvider(
  prompt: string,
  targetUrl: string,
  opts: { refuseCut?: boolean } = {},
): PreparedPromptInfo {
  const provider = detectProvider(targetUrl);
  const policy = promptPolicyFor(provider);
  const originalLength = prompt.length;

  const removed = removeBlankLines(prompt);
  let nextPrompt = removed.text;
  const removedBlankLines = removed.removed;

  const cap = policy.maxCharsPlusBreaks;
  if (opts.refuseCut && provider === 'gemini' && typeof cap === 'number' && charsPlusBreaks(nextPrompt) > cap) {
    throw new Error(geminiPromptTooLongMessage(cap, charsPlusBreaks(nextPrompt)));
  }

  let truncated = false;
  let capLabel: string | null = null;
  if (typeof policy.maxBytes === 'number' && policy.maxBytes > 0 && utf8Len(nextPrompt) > policy.maxBytes) {
    nextPrompt = truncateToBytes(nextPrompt, policy.maxBytes);
    truncated = true;
    capLabel = `${policy.maxBytes} bytes`;
  }
  if (
    typeof policy.maxCharsPlusBreaks === 'number' && policy.maxCharsPlusBreaks > 0
    && charsPlusBreaks(nextPrompt) > policy.maxCharsPlusBreaks
  ) {
    nextPrompt = truncateToCharsPlusBreaks(nextPrompt, policy.maxCharsPlusBreaks);
    truncated = true;
    capLabel = `${policy.maxCharsPlusBreaks} chars+line-breaks`;
  }

  return {
    provider,
    prompt: nextPrompt,
    originalLength,
    finalLength: nextPrompt.length,
    capLabel,
    removedBlankLines,
    truncated,
  };
}

/**
 * How far past the provider's cap a prompt is, measured as `preparePromptForProvider` measures it
 * (blank lines dropped first) and in the cap's own unit; 0 when it fits.
 */
export function promptOverflow(prompt: string, targetUrl: string): number {
  const policy = promptPolicyFor(detectProvider(targetUrl));
  const text = removeBlankLines(prompt).text;
  const overBytes = policy.maxBytes ? utf8Len(text) - policy.maxBytes : 0;
  const overChars = policy.maxCharsPlusBreaks ? charsPlusBreaks(text) - policy.maxCharsPlusBreaks : 0;
  return Math.max(0, overBytes, overChars);
}

/** A thread is one page, so telling two threads apart is telling two pages apart. */
export function isSameThread(a: string, b: string): boolean {
  return isSamePage(a, b);
}

export interface AutomationResult {
  response: string;
  title: string;
  threadUrl: string | null;
  threadLost?: true;
  /** Pictures the provider drew for this answer (Gemini, ChatGPT); absent when there are none. */
  images?: GeneratedImage[];
  /** Read while the page was still generating: part of an answer (`ProviderRunResult.cut`). */
  cut?: true;
}

function currentUrl(workerWin: BrowserWindow): string {
  try {
    return workerWin.isDestroyed() ? '' : workerWin.webContents.getURL();
  } catch {
    return '';
  }
}

export async function runAutomation(
  workerWin: BrowserWindow,
  prompt: string,
  timeoutMs: number,
  targetUrl: string,
  attachments?: string[],
  expectThreadUrl?: string,
  wantTitle = false,
  /**
   * Whether a new conversation is the provider's temporary chat. Left out = a one-shot send
   * (flow step, translation, search), which follows the user's setting; a sender that keeps
   * the conversation (chat, an /agent session) passes its own answer.
   */
  temporary?: boolean,
): Promise<AutomationResult> {
  if (isByokTargetUrl(targetUrl)) {
    throw new Error('BYOK targets must not reach browser automation');
  }
  const provider = detectProvider(targetUrl);

  // DeepSeek's new conversations are deleted after reading. Rebuild from local history instead
  // of adding turns to an old saved thread; the existing conversation must remain untouched.
  if (provider === 'deepseek' && expectThreadUrl) {
    return { response: '', title: '', threadUrl: null, threadLost: true };
  }

  // A signed-out Perplexity visitor gets only a few answers. Past them the follow-up is replayed
  // from local history as a new conversation, which starts as a fresh visitor.
  if (provider === 'perplexity' && expectThreadUrl && (await isPerplexityVisitorSpent(workerWin.webContents.session))) {
    return { response: '', title: '', threadUrl: null, threadLost: true };
  }

  if (expectThreadUrl) {
    try {
      // Reuse rather than reload when the worker is still parked on the thread: the runner
      // asks for the very same page next, and that ask is then free as well.
      await ensureOnPage(
        workerWin.webContents, expectThreadUrl, PAGE_REUSE[provider], { continuingThread: true },
      );
    } catch {
      return { response: '', title: '', threadUrl: null, threadLost: true };
    }
    if (!isSameThread(currentUrl(workerWin), expectThreadUrl)) {
      return { response: '', title: '', threadUrl: null, threadLost: true };
    }
    // Some providers render a dead thread briefly before redirecting, so wait for it to settle.
    if ((await waitForThreadSettled(workerWin.webContents, expectThreadUrl, PAGE_REUSE[provider])) === 'left') {
      return { response: '', title: '', threadUrl: null, threadLost: true };
    }
  }

  // A resumed thread is whatever it already is; only a new conversation can start temporary.
  // A caller that keeps the conversation says so; anything else is a one-shot nobody continues.
  const wantsTemporary = temporary ?? config.oneShotTemporaryChat;
  const temporaryNewChat = wantsTemporary && !expectThreadUrl && supportsTemporaryChat(provider);
  const newChatTarget = migrateRemovedTargetUrl(targetUrl);
  const navigationTarget = expectThreadUrl ?? (temporaryNewChat ? temporaryChatUrl(newChatTarget) : newChatTarget);
  // Only the send itself is a model request; a lost thread never reached the provider.
  const result = await meterLlmRequest(() => PROVIDER_RUNNER[provider](
    workerWin, prompt, timeoutMs, navigationTarget, attachments, wantTitle, Boolean(expectThreadUrl), temporaryNewChat,
  ));
  meterText(prompt, result.response);
  const { discarded, ...answer } = result;
  return { ...answer, threadUrl: discarded ? null : extractThreadUrl(provider, currentUrl(workerWin)) };
}

export function isLoginRequiredError(targetUrl: string, err: unknown): boolean {
  const provider = detectProvider(targetUrl);
  if (provider === 'chatgpt') {
    return isChatgptLoginRequiredError(err);
  }
  if (provider === 'claude') {
    return isClaudeLoginRequiredError(err);
  }
  if (provider === 'deepseek') {
    return isDeepseekLoginRequiredError(err);
  }
  if (provider === 'gemini') {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    return msg.includes('GEMINI_LOGIN_REQUIRED');
  }
  return false;
}
