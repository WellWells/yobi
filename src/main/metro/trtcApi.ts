import { browserHeaders, railJson } from '../rail/railHttp';
import type { FetchFn } from '../rail/railHttp';

const API = 'https://web.metro.taipei/apis/metrostationapi/';

export async function askTrtc(fetchFn: FetchFn, name: string, body: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const url = `${API}${name}`;
  return railJson(fetchFn, url, {
    method: 'POST',
    headers: browserHeaders(url, { 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify(body),
  }, signal);
}
