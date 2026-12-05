const LINE_ERROR_CODES = [
  'UNSUPPORTED_PLATFORM',
  'LINE_NOT_RUNNING',
  'MEMORY_READ_FAILED',
  'KEY_SCAN_EMPTY',
  'NO_KEY_DECRYPTED',
  'DB_NOT_FOUND',
  'DB_ACCESS',
  'DB_LOCKED',
  'DB_UNREADABLE',
  'CHAT_NOT_FOUND',
  'CHAT_AMBIGUOUS',
  'SENDER_NOT_FOUND',
  'SENDER_AMBIGUOUS',
  'INVALID_ARGUMENT',
  'TOKEN_NOT_FOUND',
  'E2EE_KEY_MISSING',
  'E2EE_DISABLED',
  'SEND_FAILED',
  'SEND_UNCERTAIN',
  'DUPLICATE_SEND',
  'CHANNEL_TOKEN_MISSING',
  'NATIVE_CORE_UNAVAILABLE',
  'ACCOUNT_NOT_FOUND',
  'ACCOUNT_AMBIGUOUS',
  'LOGIN_BUSY',
  'LOGIN_ENDED',
  'LOGIN_TOO_SOON',
] as const;

export type LineErrorCode = (typeof LINE_ERROR_CODES)[number];

export function isLineErrorCode(code: string): code is LineErrorCode {
  return (LINE_ERROR_CODES as readonly string[]).includes(code);
}

export const LINE_NOTES_TOKEN_TEXT = '(Notes) tab in LINE once';
export const LINE_ALBUMS_TOKEN_TEXT = '(Albums) tab in LINE once';

export const LINE_LOGIN_ENDED_TEXT = 'LINE ended the sign-in of this LINE account';

export function lineLoginEndedError(): LineError {
  return new LineError(
    'LOGIN_ENDED',
    `${LINE_LOGIN_ENDED_TEXT} (it was signed in on another computer, or its password changed) and it was not signed in again, so nothing new can be read or sent with it until the user signs it in again from the LINE connector in Settings`,
  );
}

export const LINE_PC_OFF_TEXT = 'LINE for PC is turned off in Yobi';

export function linePcOffError(): LineError {
  return new LineError(
    'ACCOUNT_NOT_FOUND',
    `${LINE_PC_OFF_TEXT} (Settings › the LINE connector), so it is not read: use an account signed in from Yobi, or turn LINE for PC on there`,
  );
}

export const LINE_UNAVAILABLE_TEXT = 'LINE is not available in Yobi on this platform yet';

export function lineUnavailableError(): LineError {
  return new LineError('UNSUPPORTED_PLATFORM', `${LINE_UNAVAILABLE_TEXT}: it works on Windows only for now, and no account can be signed in here`);
}

export const LINE_FIREWALL_BLOCKED_TEXT = 'Windows blocked the connection before it was made';

export const LINE_LOGIN_TOO_SOON_TEXT = 'It is too soon to sign this LINE account in again';

const SIGN_IN_AT = /after (\d{4}-\d{2}-\d{2} \d{2}:\d{2})/;

export function lineLoginTooSoonError(coreMessage = ''): LineError {
  const at = SIGN_IN_AT.exec(coreMessage)?.[1];
  return new LineError(
    'LOGIN_TOO_SOON',
    `${LINE_LOGIN_TOO_SOON_TEXT} after LINE ended its sign-in: it is signed in again by itself only 30 minutes after a sign-in from this computer, as LINE refuses sign-ins repeated soon and then this network for a while${at ? ` (it may after ${at})` : ''}. Nothing new can be read or sent with it until then, unless the user signs it in again now from the LINE connector in Settings`,
  );
}

export function isLoginStopped(err: unknown): err is LineError {
  return isLineError(err) && (err.code === 'LOGIN_ENDED' || err.code === 'LOGIN_TOO_SOON');
}

export class LineError extends Error {
  constructor(
    readonly code: LineErrorCode,
    message: string,
    readonly candidates?: readonly unknown[],
  ) {
    super(message);
    this.name = 'LineError';
  }
}

export function isLineError(err: unknown): err is LineError {
  return err instanceof LineError;
}
