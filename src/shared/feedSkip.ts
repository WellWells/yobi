/**
 * The rss step's "skip these kinds of articles" setup: an AI groups the feed's latest articles into
 * kinds the user ticks (`analyze`), and the rules are tried on the same articles (`try`) the way a
 * run judges them. `slot` names the field asking: a newer request for it stops the one before.
 */

import { FLOW_VAR_PREFIX } from './flowVariables';
import { escapeRegExp } from './regex';
import type { FlowVariable, SkillInstance } from './types';

export interface FeedKindsRequest {
  url: string;
  /** The model the step judges with; "" = the default model, as at run time. */
  providerUrl: string;
  slot: string;
}

export interface FeedKindChoice {
  name: string;
  count: number;
  /** Up to two titles of the kind, as the user would recognise it. */
  examples: string[];
}

export type FeedKindsResult =
  | { status: 'kinds'; total: number; kinds: FeedKindChoice[] }
  | { status: 'empty' }
  | { status: 'error'; message: string }
  | { status: 'cancelled' };

export interface FeedSkipTryRequest {
  url: string;
  /** The field's text: one rule per line. */
  rules: string;
  providerUrl: string;
  slot: string;
}

export interface FeedSkipTryItem {
  title: string;
  link: string;
  /** The 1-based rule it matched; absent = it would be handed on. */
  rule?: number;
  /** The model's few words on why, when it skips. */
  reason?: string;
}

/**
 * One article a run skipped, kept per step (`rss_skipped-<stepId>.json`) so the user can look back
 * at what the rules held back and why, after `yobi.log` has rotated.
 */
export const SKIPPED_LOG_MAX = 100;
export const SKIPPED_LOG_DAYS = 30;

export interface SkippedArticle {
  title: string;
  link: string;
  /** 1-based number of the rule, and the rule as it read when it matched. */
  rule: number;
  ruleText: string;
  reason?: string;
  /** ISO time of the run that skipped it. */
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

/** The address an rss step reads: its own, or the value of the flow setting that is all of it. */
export function rssStepFeedUrl(step: SkillInstance, variables: readonly FlowVariable[]): string {
  const url = (step.config.url ?? '').trim();
  const key = new RegExp(`^\\{\\{\\s*${FLOW_VAR_PREFIX}\\.([^}\\s]+)\\s*\\}\\}$`).exec(url)?.[1];
  if (!key) return url;
  return (variables.find((variable) => variable.key === key)?.value ?? '').trim();
}

/**
 * The rss step a flow setting is the whole skip-rules field of (`skip: "{{var.key}}"`), or null:
 * that setting gets the rules field with "pick from recent articles" in the setup wizard.
 */
export function rssStepSkippingBy(steps: readonly SkillInstance[], key: string): SkillInstance | null {
  if (!key) return null;
  const whole = wholeVariable(key);
  return steps.find((step) => step.type === 'rss' && whole.test((step.config.skip ?? '').trim())) ?? null;
}

/** The picked kinds' names as rule lines, after the rules already written (no line twice). */
export function withPickedKinds(rules: string, picked: readonly string[]): string {
  const lines = rules.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const name of picked) {
    if (!lines.includes(name.trim())) lines.push(name.trim());
  }
  return lines.join('\n');
}
