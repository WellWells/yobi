import type { RssFeedItem } from '../../feedParse';
import { feedItemTitle } from './rssRead';
import { isModelUrlMissing, type SavedKeys } from '../../../shared/byok';
import { fenceUntrusted } from '../../../shared/promptFencing';
import { responseLanguage } from '../../../shared/promptLanguage';
import { extractJsonFromLlmResponse } from '../../../shared/llmJsonExtract';

export const SKIP_JUDGE_BATCH = 30;
const JUDGE_SUMMARY_CHARS = 200;
export const FEED_ANALYSIS_MAX_ITEMS = 60;
export const SKIP_RULES_MAX = 10;

export interface SkipVerdict {
  skip: boolean;
  rule?: number;
  reason?: string;
}

const SKIP_REASON_MAX_CHARS = 120;

export function parseSkipRules(text: string | undefined): string[] {
  return (text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, SKIP_RULES_MAX);
}

export function judgeProvider(named: string | undefined, saved: SavedKeys): string {
  const url = (named ?? '').trim();
  return isModelUrlMissing(url, saved) ? '' : url;
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

function describeItem(item: RssFeedItem, index: number, withSummary: boolean): string {
  const lines = [`[${index + 1}] Title: ${feedItemTitle(item)}`];
  if (item.author) lines.push(`Author: ${item.author}`);
  if (item.categories?.length) lines.push(`Categories: ${item.categories.join(', ')}`);
  if (withSummary && item.summary) lines.push(`Summary: ${cut(item.summary, JUDGE_SUMMARY_CHARS)}`);
  return lines.join('\n');
}

export function buildSkipJudgePrompt(items: readonly RssFeedItem[], rules: readonly string[], locale: string): string {
  return [
    'Decide, for each numbered feed item, whether it is a kind of article the user asked not to receive.',
    '',
    'ITEMS:',
    fenceUntrusted('feed_items', items.map((item, i) => describeItem(item, i, true)).join('\n\n')),
    '',
    'HOW TO DECIDE:',
    '- Judge what each item is, from its title, author, categories and summary. The rules may be written in another language than the items.',
    '- A rule names a kind of article. An item that only shares words with it is not that kind: news that tickets go on sale is not a sale.',
    '- SKIP only when the item clearly is what a rule describes. When unsure, KEEP: a missed article costs the user more than an unwanted one.',
    '',
    'OUTPUT RULES (critical):',
    '- One line per item, in item order: the item number, then KEEP, or SKIP followed by the number of the rule it matches, " | " and what the item is in at most 12 words. For example: "1 KEEP" or "2 SKIP 1 | roundup of discounted headphones".',
    `- Write each reason in ${responseLanguage(locale)}.`,
    '- Nothing else: no explanations, headings or code fences.',
    '',
    'SKIP RULES (from the user, numbered):',
    ...rules.map((rule, i) => `${i + 1}. ${rule}`),
  ].join('\n');
}

export function parseSkipVerdicts(answer: string, itemCount: number, ruleCount: number): SkipVerdict[] {
  const verdicts: SkipVerdict[] = Array.from({ length: itemCount }, () => ({ skip: false }));
  let read = 0;
  for (const line of answer.split(/\r?\n/)) {
    const match = /^\W*(\d+)\W*(KEEP|SKIP)\b(?:[^\d\n|｜]{0,10}(\d+))?(?:\s*[|｜]\s*(.*))?/i.exec(line.trim());
    if (!match) continue;
    read += 1;
    const index = Number(match[1]) - 1;
    if (index < 0 || index >= itemCount || match[2].toUpperCase() !== 'SKIP') continue;
    const rule = match[3] === undefined ? undefined : Number(match[3]);
    if (rule === undefined || rule < 1 || rule > ruleCount) continue;
    const reason = cut((match[4] ?? '').replace(/[*`]/g, '').trim(), SKIP_REASON_MAX_CHARS);
    verdicts[index] = { skip: true, rule, ...(reason ? { reason } : {}) };
  }
  if (read === 0) throw new Error('The skip judge answered without any verdict line');
  return verdicts;
}

export interface FeedKind {
  name: string;
  items: number[];
}

export function buildFeedKindsPrompt(items: readonly RssFeedItem[], locale: string): string {
  return [
    'Group the numbered feed items into the kinds of article this feed publishes, so the user can pick the kinds they do not want to receive.',
    '',
    'ITEMS:',
    fenceUntrusted('feed_items', items.map((item, i) => describeItem(item, i, false)).join('\n\n')),
    '',
    'HOW TO GROUP:',
    '- 3 to 8 kinds, by what the articles are (deal roundups, sponsored posts, podcast episodes, rumors, how-to guides), not by the product they mention.',
    '- Every item belongs to exactly one kind. Items that fit no clear kind go together into one kind named for "other".',
    '- Order the kinds by how many items they hold, largest first.',
    '',
    'OUTPUT RULES (critical):',
    '- Reply with JSON only: {"kinds":[{"name":"...","items":[1,4,7]}]}',
    '- "name": a short phrase of 2 to 6 words that names the kind so it can be read as a rule on its own.',
    '- "items": the item numbers that belong to the kind.',
    `- Write every name in ${responseLanguage(locale)}.`,
  ].join('\n');
}

export function parseFeedKinds(answer: string, itemCount: number): FeedKind[] {
  const parsed = extractJsonFromLlmResponse(answer);
  const list = (parsed as { kinds?: unknown } | null)?.kinds;
  if (!Array.isArray(list)) throw new Error('The feed analysis answered without a kinds list');
  const taken = new Set<number>();
  const kinds: FeedKind[] = [];
  for (const entry of list) {
    const name = typeof (entry as { name?: unknown })?.name === 'string' ? (entry as { name: string }).name.trim() : '';
    const numbers = (entry as { items?: unknown })?.items;
    if (!name || !Array.isArray(numbers)) continue;
    const items: number[] = [];
    for (const n of numbers) {
      const i = Number(n) - 1;
      if (!Number.isInteger(i) || i < 0 || i >= itemCount || taken.has(i)) continue;
      taken.add(i);
      items.push(i);
    }
    if (items.length > 0) kinds.push({ name, items });
  }
  if (kinds.length === 0) throw new Error('The feed analysis named no kinds');
  return kinds.sort((a, b) => b.items.length - a.items.length);
}

export function judgeBatches<T>(items: readonly T[]): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += SKIP_JUDGE_BATCH) batches.push(items.slice(i, i + SKIP_JUDGE_BATCH));
  return batches;
}

export type SkipAsk = (prompt: string) => Promise<string>;

export interface SkipJudge {
  ask: SkipAsk;
  locale: string;
}

export interface SkipJudgement {
  verdicts: SkipVerdict[];
  failedBatches: number;
  firstError?: string;
}

function isStop(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  return name === 'FlowAbortError' || name === 'AbortError';
}

export async function judgeFeedItems(
  items: readonly RssFeedItem[],
  rules: readonly string[],
  ask: SkipAsk,
  locale: string,
): Promise<SkipJudgement> {
  const verdicts: SkipVerdict[] = [];
  let failedBatches = 0;
  let firstError: string | undefined;
  for (const batch of judgeBatches(items)) {
    try {
      verdicts.push(...parseSkipVerdicts(await ask(buildSkipJudgePrompt(batch, rules, locale)), batch.length, rules.length));
    } catch (err) {
      if (isStop(err)) throw err;
      failedBatches += 1;
      firstError ??= err instanceof Error ? err.message : String(err);
      verdicts.push(...batch.map(() => ({ skip: false })));
    }
  }
  return { verdicts, failedBatches, ...(firstError ? { firstError } : {}) };
}
