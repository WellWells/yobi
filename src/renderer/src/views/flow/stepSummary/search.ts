import type { SkillInstance } from '../../../../../shared/types';
import { isNamed, t } from './core';
import { stepSummary } from './summary';
import type { StepSummaryContext } from './types';

export type StepSearchField = 'name' | 'type' | 'output' | 'summary' | 'prompt' | 'code' | 'url' | 'message' | 'setting' | 'description';

export interface StepSearchEntry {
  field: StepSearchField;
  text: string;
  excerpt: boolean;
  meta?: boolean;
}

const FIELD_OF: Readonly<Record<string, StepSearchField>> = {
  prompt: 'prompt',
  code: 'code',
  command: 'code',
  url: 'url',
  urls: 'url',
  channels: 'url',
  accounts: 'url',
  message: 'message',
  title: 'message',
  body: 'message',
  subject: 'message',
  text: 'message',
  note: 'message',
  content: 'message',
};

const NOT_SEARCHED = new Set([
  'headers', 'chatIds', 'chatId', 'chat', 'calendar', 'account', 'numbers', 'arguments', 'access', 'provider',
  'fallbackProvider', 'reader', 'palette', 'backgroundStyle', 'attachmentType',
]);

export function stepSearchText(step: SkillInstance, ctx: StepSummaryContext): StepSearchEntry[] {
  const entries: StepSearchEntry[] = [];
  if (isNamed(step, ctx.t)) entries.push({ field: 'name', text: step.label.trim(), excerpt: true });
  for (const [key, raw] of Object.entries(step.config)) {
    const text = raw.trim();
    if (!text || NOT_SEARCHED.has(key) || text === 'true' || text === 'false') continue;
    if (step.type === 'http' && key === 'body') continue;
    if (step.type === 'line_send' && key === 'to') continue;
    const field = FIELD_OF[key] ?? 'setting';
    const quotable = field !== 'code' && !(step.type === 'http' && key === 'url' && /[?#]/.test(text));
    entries.push({ field, text: raw, excerpt: quotable });
  }
  if (step.outputKey) entries.push({ field: 'output', text: `{{${step.outputKey}}}`, excerpt: true, meta: true });
  entries.push({ field: 'type', text: `${t(ctx, `flow.skill.${step.type}`)} ${step.type}`, excerpt: true, meta: true });
  const summary = stepSummary(step, ctx);
  entries.push({ field: 'summary', text: [summary.primary, summary.secondary].filter(Boolean).join(' · '), excerpt: true, meta: true });
  return entries;
}
