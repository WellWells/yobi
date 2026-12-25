import type { Json } from '../flow/skills/jsonPick';
import { arr, obj, str } from '../flow/skills/jsonPick';

export type InnertubeEndpoint = 'search' | 'next' | 'browse' | 'navigation/resolve_url';

export interface YoutubeRequest {
  url: string;
  json?: string;
  signal?: AbortSignal;
}

export type YoutubeFetch = (request: YoutubeRequest) => Promise<{ status: number; text: string }>;

const WEB_CLIENT = { clientName: 'WEB', clientVersion: '2.20261201.00.00' } as const;

export class YoutubeShapeError extends Error {
  constructor(what: string) {
    super(`YouTube's answer has no ${what}; the site may have changed`);
    this.name = 'YoutubeShapeError';
  }
}

export class YoutubeStatusError extends Error {
  constructor(readonly status: number) {
    super(`YouTube answered HTTP ${status}`);
    this.name = 'YoutubeStatusError';
  }
}

export async function askInnertube(
  fetch: YoutubeFetch,
  endpoint: InnertubeEndpoint,
  body: Readonly<Record<string, string>>,
  hl: string,
  signal?: AbortSignal,
): Promise<Json> {
  const { status, text } = await fetch({
    url: `https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`,
    json: JSON.stringify({ context: { client: { ...WEB_CLIENT, hl } }, ...body }),
    ...(signal ? { signal } : {}),
  });
  if (status >= 400) throw new YoutubeStatusError(status);
  let answer: Json | undefined;
  try {
    answer = obj(JSON.parse(text));
  } catch {
    throw new YoutubeShapeError('JSON');
  }
  if (!answer) throw new YoutubeShapeError('JSON');
  return answer;
}

export function valuesOf(root: unknown, key: string): Json[] {
  const found: Json[] = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    for (const [name, value] of Object.entries(node)) {
      const hit = name === key ? obj(value) : undefined;
      if (hit) found.push(hit);
      visit(value);
    }
  };
  visit(root);
  return found;
}

export function textOf(node: unknown): string {
  const label = obj(node);
  if (!label) return str(node).trim();
  const runs = arr(label.runs).map((run) => str(obj(run)?.text)).join('');
  return (str(label.simpleText) || runs || str(label.content)).trim();
}

export function continuationOf(node: unknown): string {
  return str(valuesOf(node, 'continuationCommand')[0]?.token);
}
