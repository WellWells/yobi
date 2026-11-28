import type { BrowserWindow } from 'electron';
import { readDocumentTitle, sleep, INJECTED_SLEEP_JS, INJECTED_WAIT_FOR_JS, INJECTED_INTERCEPT_COPY_JS } from './common';
import { ensureOnPage, landingMayStillRender, PAGE_REUSE } from './pageReuse';
import { executeAutomationWithTimeout, dispatchFocusEvents, settledElementCounts } from './automationExecutor';
import { isExpiredCookie, sendLog } from '../helpers';
import { showLoginWindowIfNeeded } from '../windows';
import { PROVIDER_URLS } from '../../shared/types';
import { WORKER_USER_AGENTS } from '../userAgent';
import { applyWorkerUserAgent } from '../clientHints';
import { CHATGPT_ASSISTANT_TURN_SELECTOR, CHATGPT_INPUT_SELECTORS, CHATGPT_SUBMIT_JS } from './chatgptSendScript';
import { CHATGPT_READ_JS, cleanChatgptTitle } from './chatgptReadScript';
import { CHATGPT_PAGE_SIGNALS_JS, isLoginRequiredFromSignals } from './chatgptLoginSignals';
import type { ChatgptAuthSignals, ChatgptPageSignals } from './chatgptLoginSignals';
import { uploadFilesToChatgpt } from './chatgptUpload';
import { syncChatgptModel } from './chatgptModelSync';
import { CHATGPT_SIGN_IN_START_URL, startChatgptSignIn } from './chatgptSignIn';
import { decodeSandboxPictures, withoutSandboxLinks } from './chatgptSandboxFiles';
import { decodePageImages, MAX_GENERATED_IMAGES } from './generatedImages';
import type { ProviderRunResult } from './generatedImages';

const CHATGPT_HOME = PROVIDER_URLS.chatgpt;
const CHATGPT_AUTH_URL = 'https://auth.openai.com/';
const CHATGPT_LOGIN_REQUIRED = 'CHATGPT_LOGIN_REQUIRED';
const CHATGPT_SESSION_COOKIE_PREFIX = '__Secure-next-auth.session-token';
const CHATGPT_LOGOUT_DEBUG_COOKIE = 'oai-logout-debug-context';

export function isChatgptLoginRequiredError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes(CHATGPT_LOGIN_REQUIRED) ||
    msg.includes('ChatGPT input area not found') ||
    msg.includes('Timeout waiting for: ChatGPT input area') ||
    msg.includes('ChatGPT page indicates logged-out state')
  );
}

async function getChatgptCookies(workerWin: BrowserWindow) {
  const cookieCandidates = await Promise.all([
    workerWin.webContents.session.cookies.get({ url: CHATGPT_HOME }),
    workerWin.webContents.session.cookies.get({ url: CHATGPT_AUTH_URL }),
    workerWin.webContents.session.cookies.get({ url: 'https://chat.openai.com/' }),
  ]);
  return cookieCandidates.flat();
}

async function getChatgptAuthSignals(workerWin: BrowserWindow): Promise<ChatgptAuthSignals> {
  const cookies = await getChatgptCookies(workerWin);
  const hasSessionCookie = cookies.some(
    (cookie) =>
      cookie.name.startsWith(CHATGPT_SESSION_COOKIE_PREFIX) &&
      !isExpiredCookie(cookie.expirationDate),
  );
  const hasLogoutDebugCookie = cookies.some(
    (cookie) =>
      cookie.name === CHATGPT_LOGOUT_DEBUG_COOKIE &&
      !isExpiredCookie(cookie.expirationDate),
  );
  return { hasSessionCookie, hasLogoutDebugCookie };
}

async function getChatgptPageSignals(workerWin: BrowserWindow): Promise<ChatgptPageSignals> {
  return await workerWin.webContents.executeJavaScript(CHATGPT_PAGE_SIGNALS_JS, false) as ChatgptPageSignals;
}

async function waitForChatgptComposerOrTimeout(
  wc: import('electron').WebContents,
  maxWaitMs = 8_000,
): Promise<void> {
  const POLL_MS = 300;
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const found = await wc.executeJavaScript(
        `Boolean(document.querySelector(${JSON.stringify(CHATGPT_INPUT_SELECTORS.join(', '))}))`,
        false,
      ) as boolean;
      if (found) return;
    } catch {
    }
    await sleep(POLL_MS);
  }
}

export async function runChatgptAutomation(
  workerWin: BrowserWindow,
  prompt: string,
  timeoutMs = 60_000,
  targetUrl: string = CHATGPT_HOME,
  attachments?: string[],
  _wantTitle = false,
  continuingThread = false,
  temporary = false,
): Promise<ProviderRunResult> {
  const wc = workerWin.webContents;

  applyWorkerUserAgent(wc, WORKER_USER_AGENTS.chatgpt);

  const landing = await ensureOnPage(wc, targetUrl, PAGE_REUSE.chatgpt, { continuingThread, temporary });
  const reused = landing === 'reused';
  if (reused) sendLog('♻️ ChatGPT page kept open — typing straight into it, no reload');

  if (!reused) await waitForChatgptComposerOrTimeout(wc);

  const authSignals = await getChatgptAuthSignals(workerWin);
  const pageSignals = await getChatgptPageSignals(workerWin);
  if (isLoginRequiredFromSignals(authSignals, pageSignals)) {
    await showLoginWindowIfNeeded('ChatGPT', CHATGPT_SIGN_IN_START_URL, startChatgptSignIn);
    throw new Error(
      `${CHATGPT_LOGIN_REQUIRED}: ChatGPT page indicates logged-out state (session=${authSignals.hasSessionCookie}, logoutDebug=${authSignals.hasLogoutDebugCookie}, composer=${pageSignals.hasComposer}, sessionSignedOut=${pageSignals.sessionSignedOut})`,
    );
  }

  await syncChatgptModel(wc);

  if (attachments && attachments.length > 0) {
    const uploadLog = await uploadFilesToChatgpt(wc, attachments, 120_000);
    for (const line of uploadLog) sendLog(`[chatgpt-upload] ${line}`);
  }

  await dispatchFocusEvents(wc);

  // Called for the settling, not the count: the baseline that matters is taken in the page
  // after the composer is filled, because history can still be hydrating out here. A kept page
  // finished hydrating long ago, and a new conversation's fresh page has no history to hydrate.
  if (landingMayStillRender(wc, landing, { continuingThread })) {
    await settledElementCounts(wc, [CHATGPT_ASSISTANT_TURN_SELECTOR]);
  }

  // A new chat shows a placeholder title (localized) until ChatGPT names it.
  const placeholder = continuingThread ? '' : await readDocumentTitle(wc);

  const autoScript = buildChatgptAutomationScript(prompt, timeoutMs);
  const result = await executeAutomationWithTimeout<{ response: string; title: string; pendingTitle?: string; images?: unknown; sandboxPictures?: unknown; cut?: boolean }>(
    wc,
    autoScript,
    timeoutMs,
    'ChatGPT',
  );

  const drawn = decodePageImages(result?.images);
  if (drawn.length > 0) sendLog(`🖼️ ChatGPT drew ${drawn.length} picture(s) for this answer`);
  const made = decodeSandboxPictures(result?.sandboxPictures);
  if (made.images.length > 0) sendLog(`🖼️ ChatGPT made ${made.images.length} picture file(s) with its code runner (${made.images.map((image) => image.ext).join(', ')})`);
  const images = [...drawn, ...made.images].slice(0, MAX_GENERATED_IMAGES);
  // A picture with no words is an answer; nothing at all is not.
  if (!result || ((!result.response || result.response.trim() === '') && images.length === 0)) {
    throw new Error('ChatGPT returned empty response');
  }

  return {
    // The link to a file that came back is dead outside the page; the picture shows instead.
    response: withoutSandboxLinks(result.response || '', made).trim(),
    title: cleanChatgptTitle(result.title || '', continuingThread ? [] : [placeholder, result.pendingTitle || '']),
    ...(images.length > 0 ? { images } : {}),
    ...(result.cut === true ? { cut: true as const } : {}),
  };
}

function buildChatgptAutomationScript(
  prompt: string,
  timeoutMs: number,
): string {
  const escapedPrompt = JSON.stringify(prompt);

  return `
(async function chatgptAutomate() {
  var TIMEOUT  = ${timeoutMs};
  ${INJECTED_SLEEP_JS}
  ${INJECTED_WAIT_FOR_JS}
  ${INJECTED_INTERCEPT_COPY_JS}
  ${CHATGPT_SUBMIT_JS}
  ${CHATGPT_READ_JS}

  var submitted = await chatgptSubmit(${escapedPrompt});
  return await chatgptWaitAndRead(submitted, { timeoutMs: TIMEOUT });
})()`;
}
