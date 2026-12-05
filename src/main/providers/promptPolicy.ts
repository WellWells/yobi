import type { Provider } from '../../shared/types';
import { GEMINI_SIGNED_OUT_PROMPT_CAP, geminiPromptCap } from './geminiSignInState';

export interface ProviderPromptPolicy {
  maxBytes: number | null;
  maxCharsPlusBreaks: number | null;
}

export const PROVIDER_PROMPT_POLICIES: Record<Provider, ProviderPromptPolicy> = {
  chatgpt: { maxBytes: 65_535, maxCharsPlusBreaks: null },
  claude: { maxBytes: 100_000, maxCharsPlusBreaks: null },
  perplexity: { maxBytes: 40_000, maxCharsPlusBreaks: null },
  deepseek: { maxBytes: null, maxCharsPlusBreaks: 100_000 },
  gemini: { maxBytes: null, maxCharsPlusBreaks: GEMINI_SIGNED_OUT_PROMPT_CAP },
};

export function promptPolicyFor(provider: Provider): ProviderPromptPolicy {
  if (provider !== 'gemini') return PROVIDER_PROMPT_POLICIES[provider];
  return { maxBytes: null, maxCharsPlusBreaks: geminiPromptCap() };
}
