export const LOCALE_LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  'en-US': 'English',
  de: 'German',
  es: 'Spanish',
  fr: 'French',
  ja: 'Japanese',
  ko: 'Korean',
  'pt-BR': 'Brazilian Portuguese',
  'zh-CN': 'Simplified Chinese',
  'zh-TW': 'Traditional Chinese (Taiwan)',
};

export function isValidLocaleTag(tag: string): boolean {
  return /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(tag);
}

export function languageForLocale(locale: string): string {
  return LOCALE_LANGUAGE_NAMES[locale] ?? 'English';
}
