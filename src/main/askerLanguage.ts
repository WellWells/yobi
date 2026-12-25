import { AsyncLocalStorage } from 'node:async_hooks';
import { config } from './config';
import { getLangCache } from './i18n';

export interface AskerLanguage {
  locale: string;
  strings: Record<string, string>;
}

const asking = new AsyncLocalStorage<AskerLanguage>();

export function inAskerLanguage<T>(language: AskerLanguage | undefined, work: () => T): T {
  return language ? asking.run(language, work) : work();
}

export function askerLocale(): string {
  return asking.getStore()?.locale ?? config.locale;
}

export function askerStrings(): Record<string, string> {
  return asking.getStore()?.strings ?? getLangCache();
}
