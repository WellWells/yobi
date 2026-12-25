import { isByokTargetUrl, isModelUrlHidden, isModelUrlMissing, PROVIDER_URLS } from '../shared/types';
import type { FlowDefinition } from '../shared/types';
import type { BuiltinBuildContext, BuiltinEntry } from '../shared/linkSites/registry';
import { config, getHiddenSources } from './config';

export type AnalysisKind = 'maps' | 'article' | 'stickerEmoji';

const FIELD_OF = { maps: 'mapsTargetUrl', article: 'articleTargetUrl', stickerEmoji: 'stickerEmojiTargetUrl' } as const;

export function resolveAnalysisTarget(kind: AnalysisKind, fallback: string): string {
  const target = config.linkAnalysis?.[FIELD_OF[kind]]?.trim() ?? '';
  if (!target || isModelUrlHidden(target, getHiddenSources()) || isModelUrlMissing(target, config)) return fallback;
  return target;
}

export function isSelectableAnalysisTarget(target: string): boolean {
  if (!target || isByokTargetUrl(target)) return true;
  return (Object.values(PROVIDER_URLS) as string[]).includes(target);
}

export function buildBuiltinWithAnalysisTarget(entry: BuiltinEntry, context: BuiltinBuildContext): FlowDefinition {
  const flow = entry.build(context);
  if (entry.action !== 'analyze' && entry.action !== 'analyzeChat') return flow;
  const target = resolveAnalysisTarget('article', '');
  if (!target) return flow;
  return {
    ...flow,
    steps: flow.steps.map((step) => step.type === 'llm' ? { ...step, config: { ...step.config, provider: target } } : step),
  };
}
