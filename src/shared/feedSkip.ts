import { FLOW_VAR_PREFIX } from './flowVariables';
import { escapeRegExp } from './regex';
import type { FlowVariable, SkillInstance } from './types';

export interface FeedKindsRequest {
  url: string;
  providerUrl: string;
  slot: string;
}

export interface FeedKindChoice {
  name: string;
  count: number;
  examples: string[];
}

export type FeedKindsResult =
  | { status: 'kinds'; total: number; kinds: FeedKindChoice[] }
  | { status: 'empty' }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };

export interface FeedSkipTryRequest {
  url: string;
  rules: string;
  providerUrl: string;
  slot: string;
}

export interface FeedSkipTryItem {
  title: string;
  link: string;
  rule?: number;
  reason?: string;
}

export const SKIPPED_LOG_MAX = 100;
export const SKIPPED_LOG_DAYS = 30;

export interface SkippedArticle {
  title: string;
  link: string;
  rule: number;
  ruleText: string;
  reason?: string;
  at: string;
}

export type FeedSkipTryResult =
  | { status: 'items'; items: FeedSkipTryItem[] }
  | { status: 'empty' }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };

function wholeVariable(key: string): RegExp {
  return new RegExp(`^\\{\\{\\s*${FLOW_VAR_PREFIX}\\.${escapeRegExp(key)}\\s*\\}\\}$`);
}

export function rssStepFeedUrl(step: SkillInstance, variables: readonly FlowVariable[]): string {
  const url = (step.config.url ?? '').trim();
  const key = new RegExp(`^\\{\\{\\s*${FLOW_VAR_PREFIX}\\.([^}\\s]+)\\s*\\}\\}$`).exec(url)?.[1];
  if (!key) return url;
  return (variables.find((variable) => variable.key === key)?.value ?? '').trim();
}

export function rssStepSkippingBy(steps: readonly SkillInstance[], key: string): SkillInstance | null {
  if (!key) return null;
  const whole = wholeVariable(key);
  return steps.find((step) => step.type === 'rss' && whole.test((step.config.skip ?? '').trim())) ?? null;
}

export function withPickedKinds(rules: string, picked: readonly string[]): string {
  const lines = rules.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const name of picked) {
    if (!lines.includes(name.trim())) lines.push(name.trim());
  }
  return lines.join('\n');
}
