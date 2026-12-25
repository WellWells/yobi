import { canonicalProviderUrl, migrateRemovedTargetUrl } from '../shared/types';
import type { GeminiModelCatalog, GeminiModelChoice, GeminiModelInfo } from '../shared/geminiModels';
import { isGeminiUpsellModeId, withModelNameFirst } from './providers/geminiModelScript';
import type { PerplexityModelCatalog, PerplexityModelChoice, PerplexityModelInfo } from '../shared/perplexityModels';
import type {
  ClaudeModelCatalog,
  ClaudeModelChoice,
  ClaudeModelInfo,
  ClaudeModelOptions,
  ClaudeOptionInfo,
} from '../shared/claudeModels';
import type { ChatgptModelCatalog, ChatgptModelChoice, ChatgptModelInfo } from '../shared/chatgptModels';

export function normalizeGeminiModelChoice(raw: unknown): GeminiModelChoice {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<GeminiModelChoice>) : {};
  return {
    modelId: typeof obj.modelId === 'string' ? obj.modelId.trim() : '',
    extendedThinking: typeof obj.extendedThinking === 'boolean' ? obj.extendedThinking : null,
  };
}

export function normalizePerplexityModelChoice(raw: unknown): PerplexityModelChoice {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<PerplexityModelChoice>) : {};
  return { modelId: cleanText(obj.modelId) };
}

export function normalizePerplexityModelCatalog(raw: unknown): PerplexityModelCatalog | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PerplexityModelCatalog>;
  const seen = new Set<string>();
  const models: PerplexityModelInfo[] = [];
  for (const entry of Array.isArray(obj.models) ? obj.models : []) {
    const id = cleanText((entry as Partial<PerplexityModelInfo> | null)?.id);
    const label = cleanText((entry as Partial<PerplexityModelInfo> | null)?.label);
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label });
  }
  if (models.length === 0) return null;
  return { models, updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '' };
}

function cleanText(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
}

export function normalizeGeminiModelCatalog(raw: unknown): GeminiModelCatalog | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<GeminiModelCatalog>;
  const seen = new Set<string>();
  const models: GeminiModelInfo[] = [];
  for (const entry of Array.isArray(obj.models) ? obj.models : []) {
    const id = cleanText((entry as Partial<GeminiModelInfo> | null)?.id);
    const label = cleanText((entry as Partial<GeminiModelInfo> | null)?.label);
    if (!id || !label || seen.has(id) || isGeminiUpsellModeId(id)) continue;
    seen.add(id);
    models.push(withModelNameFirst({ id, label, sublabel: cleanText((entry as Partial<GeminiModelInfo>).sublabel) }));
  }
  if (models.length === 0) return null;
  const thinkingLabel = cleanText(obj.thinking?.label);
  return {
    models,
    thinking: thinkingLabel ? { label: thinkingLabel, sublabel: cleanText(obj.thinking?.sublabel) } : null,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
    ...(typeof obj.rev === 'number' ? { rev: obj.rev } : {}),
  };
}

function normalizeEffortModelChoice(raw: unknown): ClaudeModelChoice & ChatgptModelChoice {
  const obj = (raw && typeof raw === 'object') ? (raw as Partial<ClaudeModelChoice>) : {};
  return {
    modelId: typeof obj.modelId === 'string' ? obj.modelId.trim() : '',
    effort: typeof obj.effort === 'string' ? obj.effort.trim() : '',
    thinking: typeof obj.thinking === 'boolean' ? obj.thinking : null,
  };
}

export function normalizeClaudeModelChoice(raw: unknown): ClaudeModelChoice {
  return normalizeEffortModelChoice(raw);
}

function normalizePickerOption(raw: unknown): ClaudeOptionInfo | null {
  const entry = (raw && typeof raw === 'object') ? (raw as Partial<ClaudeOptionInfo>) : {};
  const id = cleanText(entry.id);
  const label = cleanText(entry.label);
  return id && label ? { id, label, sublabel: cleanText(entry.sublabel) } : null;
}

function normalizeClaudeModelOptions(raw: unknown): ClaudeModelOptions | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ClaudeModelOptions>;
  const efforts = (Array.isArray(obj.efforts) ? obj.efforts : [])
    .map(normalizePickerOption)
    .filter((effort): effort is ClaudeOptionInfo => effort !== null);
  const thinkingLabel = cleanText(obj.thinking?.label);
  return {
    efforts,
    thinking: thinkingLabel ? { label: thinkingLabel, sublabel: cleanText(obj.thinking?.sublabel) } : null,
  };
}

export function normalizeClaudeModelCatalog(raw: unknown): ClaudeModelCatalog | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ClaudeModelCatalog>;
  const seen = new Set<string>();
  const models: ClaudeModelInfo[] = [];
  for (const entry of Array.isArray(obj.models) ? obj.models : []) {
    const option = normalizePickerOption(entry);
    if (!option || seen.has(option.id)) continue;
    seen.add(option.id);
    const model: ClaudeModelInfo = { ...option, options: normalizeClaudeModelOptions((entry as Partial<ClaudeModelInfo>).options) };
    const legacy = (entry as Partial<ClaudeModelInfo>).legacy;
    if (typeof legacy === 'boolean') model.legacy = legacy;
    models.push(model);
  }
  if (models.length === 0) return null;
  return { models, updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '' };
}

export function normalizeChatgptModelChoice(raw: unknown): ChatgptModelChoice {
  return normalizeEffortModelChoice(raw);
}

export function normalizeChatgptModelCatalog(raw: unknown): ChatgptModelCatalog | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<ChatgptModelCatalog>;
  const seen = new Set<string>();
  const models: ChatgptModelInfo[] = [];
  for (const entry of Array.isArray(obj.models) ? obj.models : []) {
    const option = normalizePickerOption(entry);
    if (!option || seen.has(option.id)) continue;
    seen.add(option.id);
    const rawEfforts = (entry as Partial<ChatgptModelInfo>).efforts;
    const efforts = (Array.isArray(rawEfforts) ? rawEfforts : [])
      .map(normalizePickerOption)
      .filter((effort) => effort !== null);
    models.push({ ...option, efforts });
  }
  const thinkingLabel = cleanText(obj.thinking?.label);
  const thinking = thinkingLabel ? { label: thinkingLabel, sublabel: cleanText(obj.thinking?.sublabel) } : null;
  if (models.length === 0 && !thinking) return null;
  return { models, thinking, updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '' };
}

export function normalizeStoredTarget(raw: unknown): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed ? migrateRemovedTargetUrl(canonicalProviderUrl(trimmed)) : '';
}
