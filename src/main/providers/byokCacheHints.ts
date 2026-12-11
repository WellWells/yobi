export interface CacheHintOptions {
  cachePrefix?: boolean;
  conversationId?: string;
  cacheHeads?: readonly number[];
}

export interface CacheHints {
  body: Record<string, unknown>;
  headers: Record<string, string>;
}

const NONE: CacheHints = { body: {}, headers: {} };

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl.trim()).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function isOpenRouterAnthropicModel(model: string | undefined): boolean {
  return /^anthropic\//i.test(model?.trim() ?? '');
}

export function cacheHintsFor(baseUrl: string, model: string | undefined, options: CacheHintOptions): CacheHints {
  const id = options.conversationId?.trim();
  if (!options.cachePrefix || !id) return NONE;
  switch (hostOf(baseUrl)) {
    case 'api.openai.com':
    case 'api.mistral.ai':
      return { body: { prompt_cache_key: id }, headers: {} };
    case 'api.x.ai':
      return { body: {}, headers: { 'x-grok-conv-id': id } };
    case 'openrouter.ai':
      return {
        body: {
          session_id: id,
          ...(isOpenRouterAnthropicModel(model) ? { cache_control: { type: 'ephemeral' } } : {}),
        },
        headers: {},
      };
    default:
      return NONE;
  }
}

export function hasCacheHints(hints: CacheHints): boolean {
  return Object.keys(hints.body).length > 0 || Object.keys(hints.headers).length > 0;
}
