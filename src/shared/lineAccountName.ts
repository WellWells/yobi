type T = (key: string) => string;

export interface NamedLineAccount {
  kind: 'pc' | 'native';
  label: string;
  name: string;
  email: string;
}

export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return email ? `${email[0]}***` : '';
  return `${email[0]}***${email.slice(at)}`;
}

export function lineAccountName(a: NamedLineAccount, t: T): string {
  if (a.kind === 'pc') return a.label ? `${a.label} · ${t('settings.lineAccounts.pc')}` : t('settings.lineAccounts.pc');
  return a.label || a.name || maskEmail(a.email) || t('settings.lineAccounts.unnamed');
}
