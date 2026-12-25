import { fillTemplate } from '../../../../../shared/fillTemplate';
import type { SkillInstance, SkillType } from '../../../../../shared/types';
import type { StepSummary, StepSummaryContext, StepSummaryState } from './types';

export function stepDisplayName(step: SkillInstance, translate: (key: string) => string): string {
  const skill = translate(`flow.skill.${step.type}`);
  const label = step.label.trim();
  return label || skill;
}

export const FORMER_STEP_NAMES: Partial<Record<SkillType, readonly string[]>> = {
  llm: ['LLM 提示', 'LLM Prompt'],
  almanac: ["Farmer's Almanac", '农民历'],
  app_store: ['App Store／Google Play'],
  browser_js: ['Operate Page'],
  email_send: ['发送 Email'],
  gmap_reviews: ['Maps Reviews'],
  mail_fetch: ['读新邮件'],
  rss: ['RSS Feed'],
};

export function isNamed(step: SkillInstance, translate: (key: string) => string): boolean {
  const label = step.label.trim().toLowerCase();
  const same = (name: string): boolean => name.trim().toLowerCase() === label;
  return label !== '' && !same(translate(`flow.skill.${step.type}`)) && !(FORMER_STEP_NAMES[step.type] ?? []).some(same);
}

export function t(ctx: StepSummaryContext, key: string, vars?: Readonly<Record<string, string | number>>): string {
  const text = ctx.t(key);
  return vars ? fillTemplate(text, vars) : text;
}

export function parts(...items: Array<string | undefined | false | null>): string | undefined {
  const kept = items.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
  return kept.length > 0 ? kept.join(' · ') : undefined;
}

export function cut(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max).join('').trimEnd()}…`;
}

export function middle(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const keep = Math.max(2, max - 1);
  const head = Math.ceil(keep / 2);
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - (keep - head)).join('')}`;
}

export function value(step: SkillInstance, key: string): string {
  return (step.config[key] ?? '').trim();
}

export function lines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function firstLine(text: string, max = 48): string {
  return cut(lines(text)[0] ?? '', max);
}

const WHOLE_REF = /^\{\{\s*([^{}]+?)\s*\}\}$/;

export function wholeRef(text: string): string | null {
  return WHOLE_REF.exec(text.trim())?.[1] ?? null;
}

export function list(ctx: StepSummaryContext, items: readonly string[]): string {
  return items.join(t(ctx, 'flow.summary.sep'));
}

export function someOf(ctx: StepSummaryContext, items: readonly string[], noun: string, shown = 2): string {
  if (items.length <= shown) return list(ctx, items);
  return t(ctx, `flow.summary.more.${noun}`, { items: list(ctx, items.slice(0, shown)), count: items.length, more: items.length - shown });
}

export function shortUrl(raw: string, max = 40): string {
  const bare = raw.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
  return middle(bare, max);
}

export function hostOf(raw: string): string | null {
  try {
    return new URL(raw.trim()).hostname.replace(/^www\./i, '');
  } catch {
    return null;
  }
}

export function isHttpUrl(raw: string): boolean {
  return /^https?:\/\//i.test(raw.trim());
}

export function num(ctx: StepSummaryContext, n: number, fractionDigits = 0): string {
  try {
    return new Intl.NumberFormat(ctx.locale ?? 'en-US', { maximumFractionDigits: fractionDigits }).format(n);
  } catch {
    return String(n);
  }
}

export function unset(ctx: StepSummaryContext, type: SkillType, fields: readonly string[], secondary?: string): StepSummary {
  const names = fields.map((field) => t(ctx, `flow.summary.field.${type}.${field}`));
  return { primary: t(ctx, 'flow.summary.unset', { fields: list(ctx, names) }), secondary, state: 'unset' };
}

export function missing(step: SkillInstance, keys: readonly string[]): string[] {
  return keys.filter((key) => value(step, key) === '');
}

export function ok(primary: string, secondary?: string, extra: Partial<StepSummary> = {}): StepSummary {
  return { primary, secondary, state: 'ok', ...extra };
}

export function flagged(summary: StepSummary, state: Exclude<StepSummaryState, 'ok' | 'unset'>, issue: string): StepSummary {
  return { ...summary, state, issue };
}

export function outputToken(step: SkillInstance): string | undefined {
  return step.outputKey ? `{{${step.outputKey}}}` : undefined;
}

export function outputPart(ctx: StepSummaryContext, step: SkillInstance): string | undefined {
  const token = outputToken(step);
  return token ? t(ctx, 'flow.summary.output', { key: token }) : undefined;
}
