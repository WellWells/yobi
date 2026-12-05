import { stringifyMarker } from '../conversationDoc';
import type { ConversationDoc, NotionLink, ThreadMeta } from '../conversationDoc';
import { spaceNotionBlocks } from './notionBlocks';
import type { NotionPage } from './notionFetch';

const MARKER_LINE_RE = /^<!--\s*yobi:thread\s+(\{.*\})\s*-->\s*$/;

export interface NotionDocParts {
  title: string;
  thread: ThreadMeta & { notion: NotionLink };
  body: string;
}

function isNotionLink(value: unknown): value is NotionLink {
  if (!value || typeof value !== 'object') return false;
  const link = value as Record<string, unknown>;
  return typeof link.server === 'string' && typeof link.page === 'string' && /^[0-9a-f]{32}$/.test(link.page)
    && typeof link.url === 'string' && typeof link.at === 'string';
}

export function titleText(title: string): string {
  return title.replace(/\s+/g, ' ').trim() || 'Untitled';
}

function titleLine(title: string): string {
  return `# ${titleText(title)}`;
}

function markerLine(thread: ThreadMeta): string {
  return `<!-- yobi:thread ${stringifyMarker({ ...thread, v: 1 })} -->`;
}

export function buildNotionDocFile(page: NotionPage, server: string, id: string, at: string): string {
  const notion: NotionLink = { server, page: page.page, url: page.url, ...(page.icon ? { icon: page.icon } : {}), at };
  const body = spaceNotionBlocks(page.body);
  return `${titleLine(page.title)}\n${markerLine({ v: 1, id, notion })}\n${body ? `\n${body}\n` : ''}`;
}

export function notionDocParts(raw: string): NotionDocParts | null {
  const text = raw.replace(/\r\n?/g, '\n');
  const firstBreak = text.indexOf('\n');
  if (firstBreak < 0) return null;
  const secondBreak = text.indexOf('\n', firstBreak + 1);
  const h1 = /^#\s+(.+)$/.exec(text.slice(0, firstBreak));
  const marker = MARKER_LINE_RE.exec(text.slice(firstBreak + 1, secondBreak < 0 ? text.length : secondBreak));
  if (!h1 || !marker) return null;
  let thread: unknown;
  try {
    thread = JSON.parse(marker[1] ?? '');
  } catch {
    return null;
  }
  if (!thread || typeof thread !== 'object' || !isNotionLink((thread as { notion?: unknown }).notion)) return null;
  const body = secondBreak < 0 ? '' : text.slice(secondBreak + 1).replace(/^\n+/, '').replace(/\n+$/, '');
  return {
    title: (h1[1] ?? '').trim(),
    thread: { ...(thread as ThreadMeta & { notion: NotionLink }), v: 1 },
    body,
  };
}

export function isNotionDoc(raw: string): boolean {
  return notionDocParts(raw) !== null;
}

export function notionConversation(raw: string): ConversationDoc | null {
  const parts = notionDocParts(raw);
  if (!parts) return null;
  return {
    title: parts.title,
    provider: 'Notion',
    time: null,
    thread: parts.thread,
    turns: [{ prompt: '', response: parts.body, meta: {} }],
  };
}

export function writeNotionDoc(raw: string, change: { body?: string; title?: string; at: string; notion?: Partial<NotionLink> }): string | null {
  const parts = notionDocParts(raw);
  if (!parts) return null;
  const notion: NotionLink = { ...parts.thread.notion, ...change.notion, at: change.at };
  const body = (change.body ?? parts.body).replace(/\r\n?/g, '\n').replace(/^\n+/, '').replace(/\n+$/, '');
  return `${titleLine(change.title ?? parts.title)}\n${markerLine({ ...parts.thread, notion })}\n${body ? `\n${body}\n` : ''}`;
}
