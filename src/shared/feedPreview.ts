import { FLOW_VAR_PREFIX } from './flowVariables';
import { escapeRegExp } from './regex';
import { isHttpUrl } from './webUrl';
import type { FeedCandidate, FlowVariable, SkillInstance } from './types';

export interface FeedPreviewItem {
  title: string;
  link: string;
  date?: string;
}

export type FeedPreviewResult =
  | { status: 'items'; items: FeedPreviewItem[] }
  | { status: 'empty'; notFeed: boolean }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };

export type FeedDiscoveryResult =
  | { status: 'found'; feeds: FeedCandidate[] }
  | { status: 'none' }
  | { status: 'error'; message: string };

export interface FeedPreviewRequest {
  url: string;
  slot: string;
}

export function variableFeedsRssStep(steps: readonly SkillInstance[], key: string): boolean {
  if (!key) return false;
  const whole = new RegExp(`^\\{\\{\\s*${FLOW_VAR_PREFIX}\\.${escapeRegExp(key)}\\s*\\}\\}$`);
  return steps.some((step) => step.type === 'rss' && whole.test((step.config.url ?? '').trim()));
}

export function showsFeedPreview(variable: FlowVariable, steps: readonly SkillInstance[]): boolean {
  if (variable.type === 'feed') return true;
  return variable.type === 'url' && variableFeedsRssStep(steps, variable.key);
}

export function isPreviewableFeedUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return !trimmed.includes('{{') && isHttpUrl(trimmed);
}
