import { fillTemplate } from './fillTemplate';
import { LOCALE_LANGUAGE_NAMES } from './localeLanguage';

export function responseLanguage(locale: string): string {
  return `${LOCALE_LANGUAGE_NAMES[locale] ?? locale} [${locale}]`;
}

export const LANGUAGE_PLACEHOLDER_LINE = 'Write the entire response in {{language}}.';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const SPELLED_OUT_LANGUAGE_LINE = new RegExp(
  `Write the entire response in (?:${Object.entries(LOCALE_LANGUAGE_NAMES)
    .map(([locale, name]) => `${escapeRegExp(name)} \\[${escapeRegExp(locale)}\\]`)
    .join('|')})\\.`,
  'g',
);

export function withLanguagePlaceholder(template: string): string {
  return template.replace(SPELLED_OUT_LANGUAGE_LINE, LANGUAGE_PLACEHOLDER_LINE);
}

export function withPromptLanguage(template: string, locale: string): string {
  return fillTemplate(withLanguagePlaceholder(template), { language: responseLanguage(locale) });
}
