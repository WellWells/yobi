export const GITHUB_REPO_URL = 'https://github.com/WellWells/yobi';
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;

export const LANGUAGE_PACK_GUIDE_URL = `${GITHUB_REPO_URL}/blob/main/language/README.md`;

export const HOW_IT_WORKS_URLS: Readonly<Record<string, string>> = {
  'zh-TW': `${GITHUB_REPO_URL}/blob/main/README.zh-TW.md#yobi-怎麼運作`,
  'zh-CN': `${GITHUB_REPO_URL}/blob/main/README.zh-CN.md#yobi-如何工作`,
};
export const HOW_IT_WORKS_FALLBACK = `${GITHUB_REPO_URL}#how-yobi-works`;

export function howItWorksUrl(locale: string): string {
  return encodeURI(HOW_IT_WORKS_URLS[locale] ?? HOW_IT_WORKS_FALLBACK);
}
