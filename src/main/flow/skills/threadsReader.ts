import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { getSiteAccountStatus, siteSession } from '../../siteAccounts';
import { userAgentForUrl } from '../../userAgent';
import { isThreadsHost, parseThreadsPostUrl } from '../../../shared/threadsLinks';
import { FlowUserError } from '../userError';
import { signedInOnlyError } from './readAccess';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import { readThreadsThread, threadsRestrictedViewer } from './threadsPosts';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

const stayOnThreads = stayOnHosts('Threads', isThreadsHost);

export interface ThreadsReadOptions {
  signal?: AbortSignal;
  signedIn?: boolean;
  forOthers?: boolean;
}

interface PageRead extends XRead<XThread> {
  heldBack: 'visitor' | 'account' | null;
}

function shortcodeOf(finalUrl: string | undefined, url: string): string {
  const ref = parseThreadsPostUrl(finalUrl ?? '') ?? parseThreadsPostUrl(url);
  return ref && !ref.url.includes('/share/') ? ref.id : '';
}

async function readPage(url: string, signedIn: boolean, signal: AbortSignal | undefined): Promise<PageRead> {
  const { status, text, finalUrl } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnThreads,
    ...(signedIn ? { cookiesFrom: siteSession('threads') } : {}),
    signal,
  });
  if (status >= 400) return { status, value: null, heldBack: null };
  const thread = readThreadsThread(text, shortcodeOf(finalUrl, url));
  return { status, value: thread, heldBack: thread ? null : threadsRestrictedViewer(text) };
}

function restrictedError(url: string): FlowUserError {
  return new FlowUserError('flow.error.threadsRestricted', { url }, `Threads does not show this post to the signed-in account either: ${url}`);
}

function signInRequired(url: string, allowed: boolean): FlowUserError {
  if (!allowed) return signedInOnlyError('threads', url);
  return new FlowUserError(
    'flow.error.threadsSignIn',
    { url },
    `This Threads post is not open to everyone and needs a Threads sign-in (Settings › Connectors › Threads): ${url}`,
  );
}

export async function readThreadsPostThread(url: string, options: ThreadsReadOptions = {}): Promise<XRead<XThread>> {
  const { signal } = options;
  const allowed = options.signedIn !== false;
  const signedIn = allowed && await getSiteAccountStatus('threads').catch(() => false);
  let signInEnded = false;
  if (signedIn) {
    try {
      const read = await readPage(url, true, signal);
      if (read.value) {
        sendLog(`🧵 [Threads] Read signed in — ${read.value.focal.media.length} media, ${read.value.replies.length} replies`);
        return { status: read.status, value: read.value };
      }
      if (read.heldBack === 'account') throw restrictedError(url);
      signInEnded = read.heldBack === 'visitor';
      const why = `HTTP ${read.status}${signInEnded ? ', served to a visitor: the sign-in has ended' : ''}`;
      if (options.forOthers) {
        sendLog(`🧵 [Threads] The signed-in page held no post (${why})`);
        return { status: read.status, value: null };
      }
      sendLog(`🧵 [Threads] The signed-in page held no post (${why}) — reading as a visitor instead`);
    } catch (err) {
      if (err instanceof FlowUserError || signal?.aborted || options.forOthers) throw err;
      sendLog(`🧵 [Threads] Signed-in read failed: ${err instanceof Error ? err.message : String(err)} — reading as a visitor instead`);
    }
  }
  const read = await readPage(url, false, signal);
  if (read.heldBack && (!signedIn || signInEnded)) throw signInRequired(url, allowed);
  if (read.heldBack) sendLog('🧵 [Threads] Held back from visitors, and the signed-in page held no readable post');
  if (read.value) sendLog(`🧵 [Threads] Read — ${read.value.focal.media.length} media, ${read.value.replies.length} replies`);
  return { status: read.status, value: read.value };
}
