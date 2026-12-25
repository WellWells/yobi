export const WEB_API_PATH = '/api/app/';

export const WEB_HEADER = 'x-yobi';
export const WEB_PAGE_HEADER = 'x-yobi-page';

export const WEB_LOOK_ID = 'yobi-look';

export interface WebLook {
  locale: string;
  theme: string;
  strings: Record<string, string>;
  password: boolean;
  join: boolean;
  showsUntried?: true;
}

export interface WebPairRequest {
  token?: string;
  code?: string;
  name?: string;
  password?: string;
}
export type WebJoin =
  | { state: 'none' }
  | { state: 'waiting'; name: string; check: string }
  | { state: 'over'; againAt: string }
  | { state: 'allowed' };

export interface WebIconToken {
  token: string;
}

export interface WebSession {
  name: string;
  shortcut: string;
  platform: 'darwin' | 'win32' | 'linux';
  member?: true;
}

export interface WebCall {
  id: number;
  start: string;
  channel: string;
  args: unknown[];
  missing?: number[];
}

export type WebRefusal = 'here' | 'plain' | 'too_many' | 'file';

export type WebReply =
  | { value: unknown; missing?: true; files?: WebFile[] }
  | { error: string }
  | { refused: WebRefusal; message: string }
  | { later: true };

export interface WebFile {
  name: string;
  url: string;
}

export type WebEvent =
  | { hello: string; reset?: true }
  | { at: string; event: string; args: unknown[] }
  | { at: string; done: number; reply: Exclude<WebReply, { later: true }> };

export const WEB_UPLOADS_AT_ONCE = 4;

export interface WebUpload {
  path: string;
  name: string;
  size: number;
  mimeType: string;
}

export type WebErrorCode =
  | 'not_json' | 'too_large' | 'bad_json' | 'no_text' | 'not_found' | 'method_not_allowed'
  | 'invalid_key' | 'busy' | 'rate_limited' | 'no_answer' | 'failed' | 'bad_request'
  | 'pair_wrong' | 'pair_over'
  | 'login_wrong' | 'login_wait'
  | 'join_wait' | 'join_full'
  | 'unknown_flow' | 'not_runnable' | 'bad_values' | 'missing_values'
  | 'restarted'
  | 'exposed'
  | 'ask_only'
  | 'plain';

export interface WebError {
  error: WebErrorCode;
  message?: string;
}
