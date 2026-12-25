import { app } from 'electron';
import { config } from '../../config';
import { t } from '../../i18n';
import { isTaiwanUser } from '../../userRegion';
import { FlowUserError } from '../userError';
import type { PlayLabels } from './playPosts';
import { askerLocale, askerStrings } from '../../askerLanguage';

const STOREFRONT = /^[a-z]{2}$/;

export function storefrontOf(raw: string): string {
  const code = raw.trim().toLowerCase();
  return STOREFRONT.test(code) ? code : '';
}

export function defaultStorefrontFor(systemLanguages: readonly string[], taiwan: boolean): string {
  if (taiwan) return 'tw';
  const region = /[-_]([A-Za-z]{2})(?:[-_]|$)/.exec(systemLanguages[0] ?? '')?.[1] ?? '';
  return storefrontOf(region) || 'us';
}

export function currentStorefront(): string {
  const languages = app.getPreferredSystemLanguages();
  return defaultStorefrontFor(languages, isTaiwanUser(languages, config));
}

export function appStoreReadUrl(id: string, storefront: string): string {
  return `https://apps.apple.com/${storefront || currentStorefront()}/app/id${id}`;
}

export function notSoldError(store: string, region: string, url: string): FlowUserError {
  const where = `${store} ${region.toUpperCase()}`;
  return new FlowUserError('flow.error.appStoreNotSold', { store: where, url }, `${store}: the app is not offered in ${region.toUpperCase()} (HTTP 404): ${url}`);
}

export function playLanguageFor(locale: string): string {
  const [language, region] = locale.split(/[-_]/);
  if (!language) return 'en_US';
  return region ? `${language.toLowerCase()}_${region.toUpperCase()}` : language.toLowerCase();
}

export function playReadUrl(id: string, region: string): string {
  const gl = (region || currentStorefront()).toUpperCase();
  return `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}&hl=${playLanguageFor(askerLocale() || 'en-US')}&gl=${gl}`;
}

export function playLabels(): PlayLabels {
  const strings = askerStrings();
  return {
    free: t(strings, 'flow.play.free'),
    installs: (count) => t(strings, 'flow.play.installs', { count }),
    category: t(strings, 'flow.play.category'),
    contentRating: t(strings, 'flow.play.contentRating'),
    version: t(strings, 'flow.play.version'),
    updated: t(strings, 'flow.play.updated'),
    android: t(strings, 'flow.play.android'),
    whatsNew: t(strings, 'flow.play.whatsNew'),
  };
}
