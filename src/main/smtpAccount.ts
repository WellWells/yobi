import type { SmtpConfig } from './configTypes';

export function isSmtpAccountComplete(smtp: Pick<SmtpConfig, 'host' | 'user' | 'password'> | undefined): boolean {
  return Boolean(smtp?.host && smtp.user && smtp.password);
}
