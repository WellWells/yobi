import { parseUploadFailure } from './providers/fileDrop';
import { getAccountStatus } from './providers/authStatus';
import { withDeferredSignIn } from './deferredSignIn';
import { PROVIDER_LABELS, PROVIDER_URLS, providerFromUrl } from '../shared/types';
import type { Provider, Task } from '../shared/types';
import {
  PROVIDER_FALLBACK_ORDER,
  fallbackCandidates,
  fallbackReasonText,
  webProviderOf,
} from '../shared/providerFallback';
import { fillTemplate } from '../shared/fillTemplate';
import type { ProviderFallbackReason, TurnProviderSwitch } from '../shared/providerFallback';

const NO_ANSWER_FAILURES: ReadonlyArray<readonly [RegExp, ProviderFallbackReason]> = [
  [/\b(?:CHATGPT|CLAUDE|DEEPSEEK)_LOGIN_REQUIRED\b/, 'signIn'],
  [/\bGEMINI_LOGIN_REQUIRED\b/, 'signIn'],
  [/\bGEMINI_NO_ANSWER\b/, 'busy'],
  [/^Perplexity asked to sign in$/, 'signIn'],
  [/\bCLAUDE_USAGE_LIMIT:/, 'limit'],
  [/\bCLAUDE_BUSY\b/, 'busy'],
  [/\bDEEPSEEK_SEND_REFUSED:/, 'busy'],
  [/\b(?:Gemini|ChatGPT|Perplexity) input area not found\b/, 'notReady'],
  [/\bTimeout waiting for: (?:ChatGPT|Perplexity|DeepSeek) input area\b/, 'notReady'],
  [/\b(?:ChatGPT|Claude|DeepSeek) composer never registered the prompt\b/, 'notReady'],
  [/\bPerplexity never registered the prompt\b/, 'notReady'],
  [/\b(?:Claude|DeepSeek) send button is not available\b/, 'notReady'],
];

const UPLOAD_PHASE_REASONS: Record<string, ProviderFallbackReason> = {
  'not-signed-in': 'signIn',
  'composer-missing': 'notReady',
};

export function providerFallbackReason(err: unknown): ProviderFallbackReason | null {
  const message = err instanceof Error ? err.message : String(err ?? '');
  const upload = parseUploadFailure(message);
  if (upload) return UPLOAD_PHASE_REASONS[upload.phase] ?? null;
  for (const [pattern, reason] of NO_ANSWER_FAILURES) {
    if (pattern.test(message)) return reason;
  }
  return null;
}

export function taskMayFallBack(task: Task, targetUrl: string, enabled: boolean): boolean {
  if (!enabled || task.providerPinned) return false;
  if (task.source !== 'ui' && task.source !== 'hotkey') return false;
  return webProviderOf(targetUrl) !== null;
}

export interface CandidateNeeds {
  hidden: readonly Provider[];
  attachmentCount: number;
  recording?: boolean;
  imageRequest: boolean;
  temporary: boolean;
}

async function readSignedIn(provider: Provider): Promise<boolean> {
  try {
    return await getAccountStatus(provider);
  } catch {
    return false;
  }
}

export async function nextFallbackProviders(
  tried: readonly Provider[],
  needs: CandidateNeeds,
  isSignedIn: (provider: Provider) => Promise<boolean> = readSignedIn,
): Promise<Provider[]> {
  const unknown = PROVIDER_FALLBACK_ORDER.filter((provider) => !tried.includes(provider) && !needs.hidden.includes(provider));
  const answers = await Promise.all(unknown.map(async (provider) => ((await isSignedIn(provider)) ? provider : null)));
  const signedIn = new Set(answers.filter((provider): provider is Provider => provider !== null));
  return fallbackCandidates({ tried, signedIn, ...needs });
}

export interface FallbackAttempt {
  provider: Provider;
  reason: ProviderFallbackReason;
}

export type FallbackOutcome<T> =
  | { ok: true; value: T; targetUrl: string; switched: TurnProviderSwitch | null; attempts: FallbackAttempt[] }
  | { ok: false; error: unknown; targetUrl: string; attempts: FallbackAttempt[] };

export interface FallbackSendArgs<T> {
  targetUrl: string;
  enabled: boolean;
  send: (targetUrl: string) => Promise<T>;
  candidates: (tried: readonly Provider[]) => Promise<Provider[]>;
  onSwitch?: (failed: FallbackAttempt, next: Provider) => void;
}

export async function sendWithProviderFallback<T>(args: FallbackSendArgs<T>): Promise<FallbackOutcome<T>> {
  const first = webProviderOf(args.targetUrl);
  if (!args.enabled || !first) {
    try {
      return { ok: true, value: await args.send(args.targetUrl), targetUrl: args.targetUrl, switched: null, attempts: [] };
    } catch (error: unknown) {
      return { ok: false, error, targetUrl: args.targetUrl, attempts: [] };
    }
  }

  const { value: outcome, prompts } = await withDeferredSignIn(() => runChain(args, first));
  if (!outcome.ok && prompts.length > 0) await prompts[0]();
  return outcome;
}

async function runChain<T>(args: FallbackSendArgs<T>, first: Provider): Promise<FallbackOutcome<T>> {
  const attempts: FallbackAttempt[] = [];
  const tried: Provider[] = [first];
  let targetUrl = args.targetUrl;
  let firstError: unknown;
  for (;;) {
    try {
      const value = await args.send(targetUrl);
      const switched = attempts.length > 0 ? { f: attempts[0].provider, r: attempts[0].reason } : null;
      return { ok: true, value, targetUrl, switched, attempts };
    } catch (error: unknown) {
      if (attempts.length === 0) firstError = error;
      const reason = providerFallbackReason(error);
      if (!reason) return { ok: false, error, targetUrl, attempts };
      const failed = { provider: providerFromUrl(targetUrl), reason };
      attempts.push(failed);
      const [next] = await args.candidates(tried);
      if (!next) return { ok: false, error: firstError, targetUrl: args.targetUrl, attempts };
      args.onSwitch?.(failed, next);
      tried.push(next);
      targetUrl = PROVIDER_URLS[next];
    }
  }
}

export function describeFallbackFailure(
  outcome: { targetUrl: string; attempts: readonly FallbackAttempt[] },
  t: (key: string) => string,
): string {
  const [origin, ...others] = outcome.attempts;
  if (!origin) return '';
  const endedOn = providerFromUrl(outcome.targetUrl);
  if (endedOn !== origin.provider) {
    return fillTemplate(t('chat.providerFallback.sentTo'), {
      reason: fallbackReasonText(origin.provider, origin.reason, t),
      provider: PROVIDER_LABELS[endedOn],
    });
  }
  if (others.length === 0) return '';
  return fillTemplate(t('chat.providerFallback.exhausted'), {
    providers: others.map((attempt) => PROVIDER_LABELS[attempt.provider]).join(' / '),
  });
}
