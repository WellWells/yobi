import type { TurnMeta } from './conversationDoc';
import { PROVIDER_ATTACHMENT_POLICIES, PROVIDER_LABELS, PROVIDER_URLS, isByokTargetUrl, providerFromUrl } from './types';
import type { Provider } from './types';
import { chatSendDraws } from './imageRequest';
import { fillTemplate } from './fillTemplate';

export const PROVIDER_FALLBACK_REASONS = ['signIn', 'limit', 'busy', 'notReady'] as const;
export type ProviderFallbackReason = (typeof PROVIDER_FALLBACK_REASONS)[number];

export const PROVIDER_FALLBACK_ORDER: readonly Provider[] = ['gemini', 'chatgpt', 'claude', 'perplexity', 'deepseek'];

export interface TurnProviderSwitch {
  f: Provider;
  r: ProviderFallbackReason;
}

function isProvider(value: unknown): value is Provider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PROVIDER_URLS, value);
}

function isReason(value: unknown): value is ProviderFallbackReason {
  return typeof value === 'string' && (PROVIDER_FALLBACK_REASONS as readonly string[]).includes(value);
}

export function readTurnSwitch(meta: TurnMeta | undefined): TurnProviderSwitch | null {
  const raw: unknown = meta?.sw;
  if (!raw || typeof raw !== 'object') return null;
  const { f, r } = raw as { f?: unknown; r?: unknown };
  return isProvider(f) && isReason(r) ? { f, r } : null;
}

export function fallbackReasonText(provider: Provider, reason: ProviderFallbackReason, t: (key: string) => string): string {
  return fillTemplate(t(`chat.providerFallback.reason.${reason}`), { provider: PROVIDER_LABELS[provider] });
}

export function providerSwitchNotice(sw: TurnProviderSwitch, answeredBy: string, t: (key: string) => string): string {
  return fillTemplate(t('chat.providerFallback.answeredBy'), {
    reason: fallbackReasonText(sw.f, sw.r, t),
    provider: answeredBy,
  });
}

export interface FallbackCandidateArgs {
  tried: readonly Provider[];
  hidden: readonly Provider[];
  signedIn: ReadonlySet<Provider>;
  attachmentCount: number;
  recording?: boolean;
  imageRequest: boolean;
  temporary: boolean;
}

export function fallbackCandidates(args: FallbackCandidateArgs): Provider[] {
  return PROVIDER_FALLBACK_ORDER.filter((provider) => (
    !args.tried.includes(provider)
    && !args.hidden.includes(provider)
    && args.signedIn.has(provider)
    && PROVIDER_ATTACHMENT_POLICIES[provider].maxFiles >= args.attachmentCount
    && (!args.recording || provider === 'gemini')
    && (!args.imageRequest || chatSendDraws(PROVIDER_URLS[provider], { agent: false, temporary: args.temporary }))
  ));
}

export function webProviderOf(targetUrl: string): Provider | null {
  return isByokTargetUrl(targetUrl) ? null : providerFromUrl(targetUrl);
}
