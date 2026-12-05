import { isGeminiApiBaseUrl } from '../../shared/types';
import type { ByokInstance } from '../configTypes';
import { sendLog } from '../helpers';
import { anthropicModelInputTokens, isAnthropicApiUrl } from './byokAnthropic';
import { byokInstancesForUrl, fetchWithByokTimeout } from './byokClient';

export const MODEL_LIMIT_TIMEOUT_MS = 5_000;

export const MODEL_LIMIT_RETRY_MS = 10 * 60_000;

export type ByokModelRef = Pick<ByokInstance, 'baseUrl' | 'apiKey' | 'model'> & { name?: string };

interface LimitLookup {
  host: string;
  tokens: () => Promise<number | undefined>;
}

function jsonLookup(url: string, headers: Record<string, string>, read: (body: unknown) => number | undefined): LimitLookup {
  return {
    host: new URL(url).hostname,
    tokens: async () => {
      const bodyText = await fetchWithByokTimeout(url, { method: 'GET', headers }, MODEL_LIMIT_TIMEOUT_MS);
      let body: unknown;
      try {
        body = JSON.parse(bodyText);
      } catch {
        throw new Error('the reply was not JSON');
      }
      return read(body);
    },
  };
}

interface CacheEntry {
  tokens: number | undefined;
  retryAt?: number;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<number | undefined>>();

export function clearByokModelLimitCache(): void {
  cache.clear();
  inFlight.clear();
}

function positiveInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

function field(body: unknown, name: string): unknown {
  return body && typeof body === 'object' ? (body as Record<string, unknown>)[name] : undefined;
}

function hostOf(url: URL): string {
  return url.hostname.toLowerCase();
}

export function modelLimitLookup(ref: ByokModelRef): LimitLookup | null {
  const model = ref.model.trim();
  let base: URL;
  try {
    base = new URL(ref.baseUrl.trim());
  } catch {
    return null;
  }
  if (isGeminiApiBaseUrl(ref.baseUrl)) {
    const id = model.replace(/^models\//, '');
    return jsonLookup(
      `${base.origin}/v1beta/models/${encodeURIComponent(id)}`,
      { 'x-goog-api-key': ref.apiKey },
      (body) => positiveInt(field(body, 'inputTokenLimit')),
    );
  }
  if (isAnthropicApiUrl(ref.baseUrl)) {
    return {
      host: hostOf(base),
      tokens: () => anthropicModelInputTokens(ref.apiKey, ref.baseUrl, model, MODEL_LIMIT_TIMEOUT_MS),
    };
  }
  if (hostOf(base) === 'openrouter.ai') {
    return jsonLookup(
      `${base.origin}/api/v1/models`,
      { 'Authorization': `Bearer ${ref.apiKey}` },
      (body) => {
        const list = field(body, 'data');
        if (!Array.isArray(list)) return undefined;
        const entry = list.find((item) => field(item, 'id') === model);
        return positiveInt(field(entry, 'context_length')) ?? positiveInt(field(field(entry, 'top_provider'), 'context_length'));
      },
    );
  }
  return null;
}

function cacheKey(ref: ByokModelRef): string {
  const base = new URL(ref.baseUrl.trim());
  return `${base.origin}${base.pathname.replace(/\/+$/, '')}\n${ref.model.trim()}`;
}

function withoutSecret(text: string, secret: string): string {
  return secret ? text.split(secret).join('***') : text;
}

async function lookUp(ref: ByokModelRef, lookup: LimitLookup, key: string): Promise<number | undefined> {
  try {
    const tokens = await lookup.tokens();
    cache.set(key, { tokens });
    return tokens;
  } catch (err: unknown) {
    cache.set(key, { tokens: undefined, retryAt: Date.now() + MODEL_LIMIT_RETRY_MS });
    const detail = withoutSecret(err instanceof Error ? err.message : String(err), ref.apiKey);
    sendLog(`⚠️ BYOK context window unknown for "${ref.name ?? 'key'}" (${lookup.host}, ${ref.model.trim()}) — ${detail}`);
    return undefined;
  } finally {
    inFlight.delete(key);
  }
}

export async function getByokContextTokens(ref: ByokModelRef): Promise<number | undefined> {
  if (!ref.apiKey || !ref.model.trim()) return undefined;
  const lookup = modelLimitLookup(ref);
  if (!lookup) return undefined;
  const key = cacheKey(ref);
  const cached = cache.get(key);
  if (cached && (cached.retryAt === undefined || Date.now() < cached.retryAt)) return cached.tokens;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const request = lookUp(ref, lookup, key);
  inFlight.set(key, request);
  return request;
}

export async function getByokContextTokensForUrl(targetUrl: string): Promise<number | undefined> {
  let instances: ByokInstance[];
  try {
    instances = byokInstancesForUrl(targetUrl);
  } catch {
    return undefined;
  }
  const windows = await Promise.all(instances.map((instance) => getByokContextTokens(instance)));
  if (windows.some((tokens) => tokens === undefined)) return undefined;
  return Math.min(...(windows as number[]));
}
