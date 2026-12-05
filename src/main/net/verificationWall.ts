import { FlowUserError } from '../flow/userError';

const WALL_MARKS: readonly RegExp[] = [
  /\b_cf_chl_opt\b/,
  /\/cdn-cgi\/challenge-platform\/[^"'\s]*\/orchestrate\//,
  /\bid=["']?challenge-form\b/,
  /\bcf-browser-verification\b/,
  /\bcaptcha-delivery\.com\b/,
  /\bid=["']?px-captcha\b/,
  /\bid=["']?__waf_verification_challenge\b/,
  /\b_wafchallengeid\b/,
  /\baction=["']?\/errors(?:_page)?\/validateCaptcha\b/,
];

export const WALL_MAX_TEXT_CHARS = 1_500;

export function isVerificationWall(html: string, textChars: number): boolean {
  if (textChars >= WALL_MAX_TEXT_CHARS) return false;
  return WALL_MARKS.some((mark) => mark.test(html));
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return url;
  }
}

export function verificationWallMessage(site: string): string {
  return `${site} shows a human-verification check that cannot be answered unattended — skip this page and use another source`;
}

export class VerificationWallError extends FlowUserError {
  constructor(url: string) {
    const site = hostOf(url);
    super('flow.error.verificationWall', { site }, verificationWallMessage(site));
    this.name = 'VerificationWallError';
  }
}
