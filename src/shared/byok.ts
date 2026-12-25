import { providerFromUrl } from './providers';
import type { Provider } from './providers';

export const BYOK_PROVIDER_TYPES = [
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
  'deepseek',
  'xai',
  'groq',
  'mistral',
  'perplexity',
  'qwen',
  'moonshot',
  'cerebras',
  'minimax',
  'zai',
  'custom',
] as const;
export type ByokProviderType = (typeof BYOK_PROVIDER_TYPES)[number];

export const BYOK_PROVIDER_TYPE_LABELS: Record<ByokProviderType, string> = {
  openai: 'ChatGPT (OpenAI)',
  anthropic: 'Claude (Anthropic)',
  gemini: 'Gemini (Google)',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  xai: 'Grok (xAI)',
  groq: 'Groq',
  mistral: 'Mistral',
  perplexity: 'Perplexity',
  qwen: 'Qwen (DashScope)',
  moonshot: 'Kimi (Moonshot)',
  cerebras: 'Cerebras',
  minimax: 'MiniMax',
  zai: 'GLM (Z.ai)',
  custom: 'OpenAI-compatible',
} as const;

export const BYOK_DEFAULT_BASE_URLS: Record<ByokProviderType, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openrouter: 'https://openrouter.ai/api/v1',
  deepseek: 'https://api.deepseek.com/v1',
  xai: 'https://api.x.ai/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  perplexity: 'https://api.perplexity.ai',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  moonshot: 'https://api.moonshot.ai/v1',
  cerebras: 'https://api.cerebras.ai/v1',
  minimax: 'https://api.minimax.io/v1',
  zai: 'https://api.z.ai/api/paas/v4',
  custom: '',
} as const;

export const BYOK_MODEL_EXAMPLES: Record<ByokProviderType, string> = {
  openai: 'gpt-5.6-luna',
  anthropic: 'claude-opus-4-8',
  gemini: 'models/gemini-3.1-flash-lite',
  openrouter: 'anthropic/claude-sonnet-5',
  deepseek: 'deepseek-flash',
  xai: 'grok-4.5',
  groq: 'llama-3.3-70b-versatile',
  mistral: 'mistral-large-latest',
  perplexity: 'sonar-pro',
  qwen: 'qwen-plus',
  moonshot: 'kimi-k2-0905-preview',
  cerebras: 'llama-3.3-70b',
  minimax: 'MiniMax-M3',
  zai: 'glm-5.3',
  custom: '',
} as const;

export function detectByokProviderType(baseUrl: string): ByokProviderType {
  const trimmed = baseUrl.trim().replace(/\/+$/, '').toLowerCase();
  if (!trimmed) return 'custom';
  for (const type of BYOK_PROVIDER_TYPES) {
    const known = BYOK_DEFAULT_BASE_URLS[type];
    if (known && trimmed === known.toLowerCase()) return type;
  }
  return 'custom';
}

const BYOK_IMAGE_PROVIDER_TYPES: ReadonlySet<ByokProviderType> = new Set([
  'openai', 'anthropic', 'gemini', 'xai', 'openrouter',
]);

export function byokTypeTakesImages(type: ByokProviderType): boolean {
  return BYOK_IMAGE_PROVIDER_TYPES.has(type);
}

export const BYOK_CONCURRENCY_MIN = 1;
export const BYOK_CONCURRENCY_MAX = 8;

const BYOK_PAID_ONLY_PROVIDER_TYPES: ReadonlySet<ByokProviderType> = new Set(['openai', 'anthropic']);

export function defaultByokConcurrency(type: ByokProviderType): number {
  return BYOK_PAID_ONLY_PROVIDER_TYPES.has(type) ? 3 : 1;
}

export function clampByokConcurrency(raw: unknown): number | null {
  const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value)) return null;
  return Math.min(BYOK_CONCURRENCY_MAX, Math.max(BYOK_CONCURRENCY_MIN, value));
}

export function resolveByokConcurrency(stored: unknown, type: ByokProviderType): number {
  return clampByokConcurrency(stored) ?? defaultByokConcurrency(type);
}

export const BYOK_IMAGE_PROVIDER_LABELS = BYOK_PROVIDER_TYPES
  .filter(byokTypeTakesImages)
  .map((type) => BYOK_PROVIDER_TYPE_LABELS[type])
  .join(' / ');

export const BYOK_IMAGE_MAX_FILES = 5;

export function isGeminiApiBaseUrl(baseUrl: string): boolean {
  try {
    return new URL(baseUrl.trim()).hostname.toLowerCase() === new URL(BYOK_DEFAULT_BASE_URLS.gemini).hostname;
  } catch {
    return false;
  }
}

const BYOK_URL_PREFIX = 'byok://';

export function buildByokUrl(instanceId: string): string {
  return `${BYOK_URL_PREFIX}${instanceId}/`;
}

export function isByokUrl(url: string): boolean {
  return url.trim().toLowerCase().startsWith(BYOK_URL_PREFIX);
}

export function byokIdFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith(BYOK_URL_PREFIX)) return null;
  const id = trimmed.slice(BYOK_URL_PREFIX.length).split(/[/?#]/, 1)[0]?.trim();
  return id ? id : null;
}

const BYOK_GROUP_URL_PREFIX = 'byokgroup://';

export function buildByokGroupUrl(groupId: string): string {
  return `${BYOK_GROUP_URL_PREFIX}${groupId}/`;
}

export function isByokGroupUrl(url: string): boolean {
  return url.trim().toLowerCase().startsWith(BYOK_GROUP_URL_PREFIX);
}

export function byokGroupIdFromUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed.toLowerCase().startsWith(BYOK_GROUP_URL_PREFIX)) return null;
  const id = trimmed.slice(BYOK_GROUP_URL_PREFIX.length).split(/[/?#]/, 1)[0]?.trim();
  return id ? id : null;
}

export function isByokTargetUrl(url: string): boolean {
  return isByokUrl(url) || isByokGroupUrl(url);
}

export function pickerUrl(url: string): string {
  const keyId = byokIdFromUrl(url);
  if (keyId) return buildByokUrl(keyId);
  const groupId = byokGroupIdFromUrl(url);
  return groupId ? buildByokGroupUrl(groupId) : url;
}

export interface HiddenSources {
  providers: Provider[];
  byokIds: string[];
  byokGroupIds: string[];
}

export function isModelUrlHidden(url: string, hidden: HiddenSources): boolean {
  const byokId = byokIdFromUrl(url);
  if (byokId !== null) return hidden.byokIds.includes(byokId);
  const byokGroupId = byokGroupIdFromUrl(url);
  if (byokGroupId !== null) return hidden.byokGroupIds.includes(byokGroupId);
  return hidden.providers.includes(providerFromUrl(url));
}

export function isModelUrlMissing(url: string, saved: SavedKeys): boolean {
  const isSaved = (id: string | null): boolean => saved.byokInstances.some((key) => key.id === id);
  if (isByokUrl(url)) return !isSaved(byokIdFromUrl(url));
  if (!isByokGroupUrl(url)) return false;
  const groupId = byokGroupIdFromUrl(url);
  return !saved.byokGroups.find((group) => group.id === groupId)?.memberIds.some(isSaved);
}

export interface SavedKeys {
  byokInstances: ReadonlyArray<{ id: string }>;
  byokGroups: ReadonlyArray<{ id: string; memberIds: readonly string[] }>;
}

export interface ByokInstanceSnapshot {
  id: string;
  name: string;
  providerType: ByokProviderType;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  keyPreview: string;
  concurrency: number;
}

export interface ByokGroup {
  id: string;
  name: string;
  memberIds: string[];
}

export interface ByokGroupSnapshot {
  id: string;
  name: string;
  memberIds: string[];
}

export interface ByokGroupSaveRequest {
  id?: string;
  name: string;
  memberIds: string[];
}

export interface ByokSettingsSnapshot {
  instances: ByokInstanceSnapshot[];
  groups: ByokGroupSnapshot[];
}

export interface ByokInstanceSaveRequest {
  id?: string;
  name: string;
  providerType: ByokProviderType;
  baseUrl: string;
  model: string;
  apiKey: string;
  concurrency?: number;
}

export interface ByokConnectionProbe {
  id?: string;
  name?: string;
  baseUrl: string;
  apiKey: string;
  model?: string;
}

export interface ByokModelsResult {
  ok: boolean;
  models: string[];
  message?: string;
}

export interface ByokTestResult {
  ok: boolean;
  reply?: string;
  message?: string;
}

export interface ByokKeyTestResult extends ByokTestResult {
  id: string;
}
