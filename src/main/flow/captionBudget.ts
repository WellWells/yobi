import type { SkillInstance } from '../../shared/types';
import { parseBotPlatform } from '../../shared/types';
import { escapeRegExp } from '../../shared/regex';
import {
  formatResponseForTelegramHtml,
  TELEGRAM_CAPTION_LIMIT,
  telegramVisibleLength,
} from '../telegram/formatter';
import { interpolate } from './interpolation';

export const CAPTION_BUDGET_KEY = '__captionBudget';

const MODEL_TARGET_SHARE = 0.85;

const MIN_BUDGET = 120;

const JOIN_CHARS = 2;

const VARIABLE = /\{\{\s*([^}]+?)\s*\}\}/g;

function refersTo(template: string, outputKey: string): boolean {
  return new RegExp(`\\{\\{\\s*${escapeRegExp(outputKey)}(?:\\.text)?\\s*\\}\\}`).test(template);
}

function isOutputOf(name: string, keys: ReadonlySet<string>): boolean {
  const dot = name.indexOf('.');
  return keys.has(name) || (dot > 0 && keys.has(name.slice(0, dot)));
}

function sendsToTelegram(step: SkillInstance, context: Map<string, string>): boolean {
  const platform = parseBotPlatform(step.config.platform) ?? parseBotPlatform(context.get('bot.triggerPlatform')) ?? 'telegram';
  return platform === 'telegram';
}

function hasOtherFile(template: string, pending: ReadonlySet<string>, context: Map<string, string>): boolean {
  if (!template.trim()) return false;
  const names = [...template.matchAll(VARIABLE)].map((match) => match[1]);
  if (names.some((name) => isOutputOf(name, pending))) return false;
  return interpolate(template, context).trim() !== '';
}

function framingLength(template: string, outputKey: string, pending: ReadonlySet<string>, context: Map<string, string>): number {
  const withoutAnswer = template.replace(VARIABLE, (whole: string, name: string) => (
    name === outputKey || name === `${outputKey}.text` || isOutputOf(name, pending) ? '' : whole
  ));
  const framing = interpolate(withoutAnswer, context).trim();
  return framing ? telegramVisibleLength(formatResponseForTelegramHtml(framing)) + JOIN_CHARS : 0;
}

export function captionBudgetFor(steps: readonly SkillInstance[], index: number, context: Map<string, string>): number {
  const outputKey = steps[index]?.outputKey;
  if (!outputKey) return 0;
  const pending = new Set(steps.slice(index).map((step) => step.outputKey).filter(Boolean));
  for (const step of steps.slice(index + 1)) {
    if (step.type !== 'bot') continue;
    const message = step.config.message ?? '';
    if (!refersTo(message, outputKey) || !sendsToTelegram(step, context)) continue;
    if (!hasOtherFile(step.config.attachment ?? '', pending, context)) return 0;
    const room = TELEGRAM_CAPTION_LIMIT - framingLength(message, outputKey, pending, context);
    return Math.max(MIN_BUDGET, Math.floor(room * MODEL_TARGET_SHARE));
  }
  return 0;
}

export function withCaptionBudget(prompt: string, budget: number): string {
  if (!(budget > 0)) return prompt;
  return `LENGTH LIMIT (critical):
- The reply is posted as an image caption that holds only a little text. Keep the whole reply under ${budget} characters, counting every letter, space, emoji, hashtag and line break; anything past that is cut off.
- Fit the content to that length: keep the main points, drop detail, and finish the last sentence rather than run over.
- Every other instruction below still applies within this length.

${prompt}`;
}
