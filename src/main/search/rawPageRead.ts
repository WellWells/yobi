import { fetchRawResponse } from '../pageLoader';
import type { RawFetchResponse } from '../pageLoader';
import { userAgentForUrl } from '../userAgent';
import { MAX_CONTENT_CHARS } from '../urlParser';
import { readPageText } from './pageText';
import { extractPublishedAt, toPlausibleDate } from './publishedAt';
import { blockSignal, retryAfterMs } from '../net/hostPolicy';
import { isVerificationWall } from '../net/verificationWall';
import type { HostPolicy } from '../net/hostPolicy';

export const MARKDOWN_ACCEPT = 'text/markdown, text/html;q=0.9, */*;q=0.8';

export interface RawPage {
  status: number;
  text: string;
  title: string;
  publishedAt: string;
  whole: boolean;
  scripted: boolean;
  walled: boolean;
}

const FRONTMATTER = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const DATE_KEYS = ['date', 'published', 'datePublished', 'pubDate'] as const;

function frontmatterValue(block: string, key: string): string {
  const match = new RegExp(`^${key}:[ \\t]*(.+)$`, 'm').exec(block);
  return match ? match[1].trim().replace(/^(['"])(.*)\1$/, '$2') : '';
}

function markdownPage(markdown: string): Pick<RawPage, 'text' | 'title' | 'publishedAt'> {
  const front = FRONTMATTER.exec(markdown);
  const block = front?.[1] ?? '';
  const body = (front ? markdown.slice(front[0].length) : markdown).trim();
  const title = frontmatterValue(block, 'title') || (/^#[ \t]+(.+)$/m.exec(body)?.[1].trim() ?? '');
  const rawDate = DATE_KEYS.map((key) => frontmatterValue(block, key)).find(Boolean) ?? '';
  return {
    text: body.length > MAX_CONTENT_CHARS ? body.slice(0, MAX_CONTENT_CHARS) : body,
    title,
    publishedAt: rawDate ? toPlausibleDate(rawDate) : '',
  };
}

async function toPage(raw: RawFetchResponse, url: string): Promise<RawPage> {
  if (/^text\/markdown\b/i.test(raw.headers?.['content-type'] ?? '')) {
    return { status: raw.status, whole: false, scripted: false, walled: false, ...markdownPage(raw.text) };
  }
  const parsed = await readPageText(raw.text, url);
  return {
    status: raw.status,
    text: parsed.cleanedText,
    title: parsed.title && parsed.title !== url ? parsed.title : '',
    publishedAt: extractPublishedAt(raw.text),
    whole: parsed.whole,
    scripted: /<script\b/i.test(raw.text),
    walled: isVerificationWall(raw.text, parsed.cleanedText.length),
  };
}

export async function readRawPage(
  url: string,
  host: string,
  policy: HostPolicy,
  validateRedirectHost: (host: string) => void,
  signal: AbortSignal,
): Promise<RawPage> {
  const send = (markdown: boolean): Promise<RawFetchResponse> => fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...(markdown ? { Accept: MARKDOWN_ACCEPT } : {}) },
    validateRedirectHost,
    signal,
    ...(markdown ? { cache: 'no-store' as const } : {}),
  });

  const markdown = policy.sendsMarkdown(host);
  await policy.waitTurn(host, signal);
  const first = await send(markdown);
  const firstBlock = blockSignal(first.status, first.headers);
  if (!firstBlock) {
    policy.record(host, { kind: 'ok' });
    return toPage(first, url);
  }
  if (!markdown) {
    policy.record(host, { kind: 'blocked', block: firstBlock, markdownOnly: false, retryAfterMs: retryAfterMs(first.headers) });
    return toPage(first, url);
  }
  const plain = await send(false);
  const plainBlock = blockSignal(plain.status, plain.headers);
  policy.record(host, plainBlock
    ? { kind: 'blocked', block: plainBlock, markdownOnly: false, retryAfterMs: retryAfterMs(plain.headers) }
    : { kind: 'blocked', block: firstBlock, markdownOnly: true });
  return toPage(plain, url);
}
