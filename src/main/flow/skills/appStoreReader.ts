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

/** The storefront a pasted link is read in: its own, else the user's (as the App Store step does). */
function storefrontFor(link: PostLink): string {
  return parseAppStoreUrl(link.url)?.storefront || currentStorefront();
}

/**
 * An app's App Store page, signed out, with one plain request, in the link's storefront (else the
 * user's): the card and the description are in the page itself. `value` is null when the page held
 * no app (a 404: the app is not sold in that storefront, or is gone). `signal` (a flow's Stop)
 * aborts the request in flight.
 */
export async function readAppStoreThread(link: PostLink, signal?: AbortSignal): Promise<XRead<XThread>> {
  const url = appStoreReadUrl(link.id, storefrontFor(link));
  const { status, text } = await getAppPage(url, signal);
  return { status, value: status < 400 ? readAppStorePage(text, url, link.id) : null };
}

/** A pasted link's 404: not sold in the storefront it was read in, worded as the App Store step does. */
export function appStoreNotFound(link: PostLink): FlowUserError {
  const storefront = storefrontFor(link);
  return notSoldError('App Store', storefront, appStoreReadUrl(link.id, storefront));
}

/** The same page read as the app's data, for the App Store step. */
export async function readAppStoreApp(url: string, id: string, signal?: AbortSignal): Promise<XRead<AppStoreApp>> {
  const { status, text } = await getAppPage(url, signal);
  return { status, value: status < 400 ? parseAppStorePage(text, url, id) : null };
}
