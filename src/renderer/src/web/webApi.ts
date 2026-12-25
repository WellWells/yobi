import { WEB_API_PATH, WEB_HEADER, WEB_PAGE_HEADER } from '../../../shared/webApp';
import type { WebError, WebErrorCode } from '../../../shared/webApp';

const REQUEST_TIMEOUT_MS = 20_000;

export class Refused extends Error {
  constructor(readonly code: WebErrorCode) {
    super(code);
  }
}

export class Unreachable extends Error {
  constructor(readonly proxy = false) {
    super('unreachable');
  }
}

export const PAGE_ID = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const HEADERS = { [WEB_HEADER]: '1', [WEB_PAGE_HEADER]: PAGE_ID };

export function apiUrl(route: string): string {
  return `.${WEB_API_PATH}${route}`;
}

export function refusalOf(body: unknown): Refused | Unreachable {
  const code = (body as Partial<WebError> | null)?.error;
  return typeof code === 'string' ? new Refused(code) : new Unreachable(true);
}

export async function request(route: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(apiUrl(route), {
      ...init, cache: 'no-store', credentials: 'same-origin', headers: { ...HEADERS, ...init.headers },
    });
  } catch {
    throw new Unreachable();
  }
  if (response.ok) return response;
  if (response.status === 503) throw new Unreachable();
  throw refusalOf(await response.json().catch(() => null));
}

async function json<T>(route: string, init: RequestInit): Promise<T> {
  const response = await request(route, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  try {
    return await response.json() as T;
  } catch (err: unknown) {
    throw new Unreachable(err instanceof SyntaxError);
  }
}

export function get<T>(route: string): Promise<T> {
  return json(route, {});
}

export function post<T = unknown>(route: string, body: object = {}, headers: Record<string, string> = {}): Promise<T> {
  return json(route, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

export function upload<T>(name: string, data: BodyInit): Promise<T> {
  return request('files', {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) },
    body: data,
  }).then((response) => response.json() as Promise<T>);
}
