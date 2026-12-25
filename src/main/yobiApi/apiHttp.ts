import type * as http from 'node:http';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { WebErrorCode } from '../../shared/webApp';

const zip = promisify(gzip);
const ZIP_FROM = 2_048;

const BODY_MAX = 65_536;

export class RefusedRequest extends Error {
  constructor(readonly status: number, readonly code: WebErrorCode, readonly headers: http.OutgoingHttpHeaders = {}, readonly said = '') {
    super(code);
  }
}

export async function readBytes(req: http.IncomingMessage, max: number): Promise<Buffer> {
  if (Number(req.headers['content-length']) > max) throw new RefusedRequest(413, 'too_large');
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    total += chunk.length;
    if (total > max) throw new RefusedRequest(413, 'too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

export async function readJson(req: http.IncomingMessage, max = BODY_MAX): Promise<Record<string, unknown>> {
  if (!/^application\/json\s*(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new RefusedRequest(415, 'not_json');
  const body = await readBytes(req, max);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch {
    throw new RefusedRequest(400, 'bad_json');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new RefusedRequest(400, 'bad_json');
  return parsed as Record<string, unknown>;
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function writeHead(res: http.ServerResponse, status: number, type: string, headers: http.OutgoingHttpHeaders = {}): void {
  res.writeHead(status, {
    'content-type': /^text\/|\b(?:json|javascript|ndjson|x-ndjson)$/.test(type) ? `${type}; charset=utf-8` : type,
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
}

export function send(
  res: http.ServerResponse, status: number, type: string, body: string | Buffer, headers?: http.OutgoingHttpHeaders,
): void {
  writeHead(res, status, type, headers);
  res.end(body);
}

export function sendJson(
  res: http.ServerResponse, status: number, body: unknown, headers?: http.OutgoingHttpHeaders, asked?: http.IncomingMessage,
): void {
  const text = JSON.stringify(body);
  if (!asked || text.length < ZIP_FROM || !/\bgzip\b/.test(String(asked.headers['accept-encoding'] ?? ''))) {
    send(res, status, 'application/json', text, headers);
    return;
  }
  void zip(text).then(
    (packed) => { if (!res.destroyed) send(res, status, 'application/json', packed, { ...headers, 'content-encoding': 'gzip' }); },
    () => { res.destroy(); },
  );
}

export function keepAlive(res: http.ServerResponse, type: string, beat: string, everyMs: number): () => void {
  const timer = setInterval(() => {
    if (res.destroyed) return;
    if (!res.headersSent) writeHead(res, 200, type);
    res.write(beat);
  }, everyMs);
  const stop = (): void => clearInterval(timer);
  res.once('close', stop);
  return stop;
}
