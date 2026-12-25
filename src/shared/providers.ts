export const PROVIDER_URLS = {
  gemini: 'https://gemini.google.com/',
  claude: 'https://claude.ai/new',
  chatgpt: 'https://chatgpt.com/',
  perplexity: 'https://www.perplexity.ai/',
  deepseek: 'https://chat.deepseek.com/',
} as const;

export type Provider = keyof typeof PROVIDER_URLS;

export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: 'Gemini',
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  deepseek: 'DeepSeek',
} as const;

export const DEFAULT_FLOW_PROVIDER = 'gemini' satisfies Provider;

export const PROVIDERS = ['gemini', 'claude', 'chatgpt', 'perplexity', 'deepseek'] as const;

export const AUTH_PROVIDERS = ['gemini', 'claude', 'chatgpt', 'perplexity', 'deepseek'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export const LOGIN_REQUIRED_PROVIDERS = ['claude', 'chatgpt', 'deepseek'] as const;
export type LoginRequiredProvider = (typeof LOGIN_REQUIRED_PROVIDERS)[number];

export function loginRequiredProviderForUrl(url: string): LoginRequiredProvider | null {
  return LOGIN_REQUIRED_PROVIDERS.find((provider) => PROVIDER_URLS[provider] === url) ?? null;
}

export const DEFAULT_PROVIDER_COMMANDS: Record<Provider, string> = {
  chatgpt: 'gpt',
  claude: 'claude',
  gemini: 'gemini',
  perplexity: 'pplx',
  deepseek: 'deepseek',
} as const;

export function providerFromUrl(url: string): Provider {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes('perplexity.ai')) return 'perplexity';
    if (host.includes('chatgpt.com') || host.includes('chat.openai.com')) return 'chatgpt';
    if (host === 'claude.ai' || host.endsWith('.claude.ai')) return 'claude';
    if (host === 'chat.deepseek.com') return 'deepseek';
  } catch {
  }
  return 'gemini';
}

const BUILTIN_PROVIDER_URLS: readonly string[] = Object.values(PROVIDER_URLS);

export function canonicalProviderUrl(url: string): string {
  const bare = url.replace(/\/+$/, '');
  return BUILTIN_PROVIDER_URLS.find((known) => known.replace(/\/+$/, '') === bare) ?? url;
}

export function migrateRemovedTargetUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'duck.ai' || host.endsWith('.duck.ai')) return PROVIDER_URLS.gemini;
  } catch {
  }
  return url;
}

export interface ProviderAttachmentPolicy {
  maxFiles: number;
  maxFileBytes?: number;
  refusedExtensions?: readonly string[];
}

export const PROVIDER_ATTACHMENT_POLICIES: Record<Provider, ProviderAttachmentPolicy> = {
  gemini: { maxFiles: 10 },
  chatgpt: { maxFiles: 10 },
  claude: { maxFiles: 10 },
  perplexity: { maxFiles: 0 },
  deepseek: {
    maxFiles: 50,
    maxFileBytes: 100 * 1024 * 1024,
    refusedExtensions: [
      'heic', 'heif', 'rtf', 'odt', 'ods', 'odp',
      'text', 'jsonl', 'ndjson', 'env', 'zig', 'svelte', 'astro', 'gql', 'tfvars',
      'gitattributes', 'editorconfig', 'makefile',
    ],
  },
};

export const UPLOAD_CAPABLE_PROVIDER_LABELS = PROVIDERS
  .filter((provider) => PROVIDER_ATTACHMENT_POLICIES[provider].maxFiles > 0)
  .map((provider) => PROVIDER_LABELS[provider])
  .join(' / ');
