import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parseAppStoreUrl } from '../../../shared/linkSites/appStoreLinks';
import type { FlowUserError } from '../userError';
import { parseAppStorePage, readAppStorePage } from './appStorePosts';
import type { AppStoreApp } from './appStorePosts';
import type { PostLink } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import { appStoreReadUrl, currentStorefront, notSoldError } from './storeRegion';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

const stayOnAppStore = stayOnHosts('App Store', (host) => host === 'apps.apple.com');

function getAppPage(url: string, signal: AbortSignal | undefined): Promise<{ status: number; text: string }> {
  return fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnAppStore,
    signal,
  });
}

function storefrontFor(link: PostLink): string {
  return parseAppStoreUrl(link.url)?.storefront || currentStorefront();
}

export async function readAppStoreThread(link: PostLink, signal?: AbortSignal): Promise<XRead<XThread>> {
  const url = appStoreReadUrl(link.id, storefrontFor(link));
  const { status, text } = await getAppPage(url, signal);
  return { status, value: status < 400 ? readAppStorePage(text, url, link.id) : null };
}

export function appStoreNotFound(link: PostLink): FlowUserError {
  const storefront = storefrontFor(link);
  return notSoldError('App Store', storefront, appStoreReadUrl(link.id, storefront));
}

export async function readAppStoreApp(url: string, id: string, signal?: AbortSignal): Promise<XRead<AppStoreApp>> {
  const { status, text } = await getAppPage(url, signal);
  return { status, value: status < 400 ? parseAppStorePage(text, url, id) : null };
}
