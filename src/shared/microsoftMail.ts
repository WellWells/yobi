export const MICROSOFT_MAIL_CLIENT_ID = '2c32a320-d83d-4cd5-87fb-f7c809eaeb3a';

export const MICROSOFT_REDIRECT_URI = 'http://localhost/callback';

export const MICROSOFT_AUTHORIZE_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
export const MICROSOFT_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

export const MICROSOFT_MAIL_SCOPES = [
  'https://outlook.office.com/IMAP.AccessAsUser.All',
  'https://outlook.office.com/SMTP.Send',
  'offline_access',
  'openid',
  'email',
  'profile',
] as const;

export const MICROSOFT_CONSUMER_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

export const MICROSOFT_IMAP = { host: 'outlook.office365.com', port: 993 } as const;
export const MICROSOFT_SMTP_PERSONAL = { host: 'smtp-mail.outlook.com', port: 587 } as const;
export const MICROSOFT_SMTP_WORK = { host: 'smtp.office365.com', port: 587 } as const;

export type MailAuthKind = 'password' | 'microsoft';

export function microsoftSignInAvailable(): boolean {
  return MICROSOFT_MAIL_CLIENT_ID.trim() !== '';
}
