import { SITE_ACCOUNTS, SITE_ACCOUNT_LABELS } from '../../../shared/types';
import type { SiteAccount } from '../../../shared/types';
import { FlowUserError } from '../userError';
import type { XThread } from './xPosts';

export type SignInUse = 'full' | 'posts' | 'others' | 'none';

export interface ReadAccess {
  interactive: boolean;
  signIn: SignInUse;
  sites?: readonly SiteAccount[];
}

export function signInUseOf(mark: string | undefined): SignInUse {
  return mark === 'full' || mark === 'posts' || mark === 'others' ? mark : 'none';
}

export function signedInSitesOf(list: string | undefined): SiteAccount[] {
  const named = new Set((list ?? '').split(','));
  return SITE_ACCOUNTS.filter((site) => named.has(site));
}

export function readAccessOf(config: Readonly<Record<string, string>>): ReadAccess {
  return { interactive: config.__interactive === '1', signIn: signInUseOf(config.__signedIn), sites: signedInSitesOf(config.__signedInSites) };
}

export function signInForSite(access: Partial<ReadAccess> | undefined, site: SiteAccount | undefined): SignInUse {
  const signIn = access?.signIn ?? 'none';
  if (signIn === 'none' || !site) return signIn;
  return access?.sites?.includes(site) ? 'full' : signIn;
}

export function signedInOnlyError(site: SiteAccount, url: string): FlowUserError {
  const label = SITE_ACCOUNT_LABELS[site];
  return new FlowUserError(
    'flow.error.othersSignedInOnly',
    { site: label },
    `${label} shows this only signed in, and this run may not use the sign-in for it: ${url}`,
  );
}

export function isSignedInOnly(err: unknown): boolean {
  return err instanceof FlowUserError && err.key === 'flow.error.othersSignedInOnly';
}

export function notForOthersError(site: SiteAccount, url: string): FlowUserError {
  const label = SITE_ACCOUNT_LABELS[site];
  return new FlowUserError(
    'flow.error.othersNoStories',
    { site: label },
    `${label} stories and profiles are read only for an admin in a private chat with the bot, or for a holder of the ${label} connector: ${url}`,
  );
}

function restrictedPostError(site: SiteAccount, url: string): FlowUserError {
  const label = SITE_ACCOUNT_LABELS[site];
  return new FlowUserError(
    'flow.error.othersRestricted',
    { site: label },
    `${label} shows this post to some people only; it is read only for an admin: ${url}`,
  );
}

export function threadForOthers(thread: XThread, site: SiteAccount, url: string): XThread {
  if (thread.focal.audience === 'restricted') throw restrictedPostError(site, url);
  return publicThread(thread);
}

function publicThread(thread: XThread): XThread {
  const replies = thread.replies.filter((reply) => reply.audience !== 'restricted');
  return { ...thread, replies };
}
