import { FlowUserError } from '../flow/userError';

const SIGN_IN_SEGMENT = /\/(?:sign[-_]?in|(?:qr)?log[-_]?in|authwall)(?:\.[a-z]{2,5})?(?=[/;]|$)/i;

export function isSignInAddress(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { pathname, hash } = new URL(address);
  const route = /^#!?(\/[^?]*)/.exec(hash)?.[1] ?? '';
  return SIGN_IN_SEGMENT.test(pathname) || SIGN_IN_SEGMENT.test(route);
}

export function sentToSignIn(asked: string, landed: string): boolean {
  return isSignInAddress(landed) && !isSignInAddress(asked);
}

function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname.toLowerCase() : url;
}

const SENT_TO_SIGN_IN = 'sent this page to its sign-in page';

export function saysSentToSignIn(observation: string): boolean {
  return observation.startsWith('ERROR') && observation.includes(SENT_TO_SIGN_IN);
}

export function signInPageMessage(site: string): string {
  return `${site} ${SENT_TO_SIGN_IN}, and pages are read signed out — the sign-in form is not the page. Use another source; if the user asked about this page itself, the answer says first that it needs signing in and was not read`;
}

export class SignInPageError extends FlowUserError {
  constructor(url: string) {
    const site = hostOf(url);
    super('flow.error.signInPage', { site }, signInPageMessage(site));
    this.name = 'SignInPageError';
  }
}
