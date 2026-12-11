import { BUILTIN_PAGE_SERVER_ID } from '../../shared/builtinConnectors';
import { linksIn, asksAboutLink } from '../../shared/linkQuestion';
import type { LinkSiteFilter } from '../../shared/linkRecognition';
import { matchLink, postReadsAsPage } from '../../shared/linkSites/rows';
import { pageAnalyzeLink } from '../../shared/pageAnalyzeLine';
import { pictureLinkOf } from '../../shared/pictureLink';
import type { AgentLinkedPage, AgentRunState, BotPageForward } from '../../shared/types';
import { escapePostMarkdown } from '../../shared/xMedia';
import { linkRequestText } from '../botChat/wakeWord';
import { config } from '../config';
import { t } from '../i18n';
import { isPlaceLink } from '../mapQuestion';
import { isSingleUrl } from '../urlParser';
import type { PageRead } from './pageReader';

const PAGE_FORWARD_IMAGES_MAX = 4;
const PRODUCT_FORWARD_IMAGES_MAX = 10;

export type BotPageRead = { kind: 'forward'; page: PageRead } | { kind: 'agent'; linked: AgentLinkedPage };

function readsAsPage(link: string, allows: LinkSiteFilter): boolean {
  if (isPlaceLink(link) || pictureLinkOf(link)) return false;
  const match = matchLink(link);
  return !match || (match.ref.shape === 'post' && (allows(match.ref.site) || postReadsAsPage(match.ref.site)));
}

export function botPageLinkOf(goal: string, allows: LinkSiteFilter): string | null {
  if (!config.pageConnectorEnabled) return null;
  const link = linkRequestText(goal).trim();
  return isSingleUrl(link) && readsAsPage(link, allows) ? link : null;
}

export function botPageAnalyzeLinkOf(goal: string, allows: LinkSiteFilter): string | null {
  const link = pageAnalyzeLink(goal);
  return link ? botPageLinkOf(link, allows) : null;
}

export function askedPageLinkOf(goal: string, allows: LinkSiteFilter): string | null {
  if (!config.pageConnectorEnabled || !asksAboutLink(goal)) return null;
  const [link, ...others] = linksIn(goal);
  return link && others.length === 0 && readsAsPage(link, allows) ? link : null;
}

function linkedPageOf(page: PageRead): AgentLinkedPage {
  return { url: page.url, title: page.title, text: page.text, truncated: page.truncated, ...(page.archived ? { archived: page.archived } : {}) };
}

function forTheAgent(read: BotPageRead): BotPageRead {
  return read.kind === 'forward' ? { kind: 'agent', linked: linkedPageOf(read.page) } : read;
}

export async function readBotPageLink(url: string, signal?: AbortSignal): Promise<BotPageRead> {
  const { readPageLink } = await import('./pageReadLive');
  try {
    const page = await readPageLink(url, signal);
    signal?.throwIfAborted();
    return page.complete ? { kind: 'forward', page } : { kind: 'agent', linked: linkedPageOf(page) };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { kind: 'agent', linked: { url, title: '', text: '', truncated: false, failure: err instanceof Error ? err.message : String(err) } };
  }
}

function canReadPagesItself(state: AgentRunState): boolean {
  const connectors = state.botGrants?.connectors;
  return state.web !== false || connectors === 'all' || (Array.isArray(connectors) && connectors.includes(BUILTIN_PAGE_SERVER_ID));
}

export interface BotRunPageScope {
  named: readonly string[];
  allows: LinkSiteFilter;
  modelNamed?: boolean;
}

export async function readBotRunPage(state: AgentRunState, scope: BotRunPageScope, signal?: AbortSignal): Promise<BotPageRead | null> {
  const bare = scope.named.length === 0 && !state.replyTo ? botPageLinkOf(state.goal, scope.allows) : null;
  if (bare) {
    const read = await readBotPageLink(bare, signal);
    return scope.modelNamed ? forTheAgent(read) : read;
  }
  const asked = canReadPagesItself(state) ? null : askedPageLinkOf(state.goal, scope.allows);
  return asked ? forTheAgent(await readBotPageLink(asked, signal)) : null;
}

export function pageForwardOf(page: PageRead, strings: Record<string, string>): BotPageForward {
  const archived = page.archived ? t(strings, 'bot.page.archived', { date: page.archived.day }) : '';
  const source = [page.site, page.publishedAt, archived].filter(Boolean).join(' · ');
  const replies = page.replyCount ? t(strings, 'bot.page.replies', { count: String(page.replyCount) }) : '';
  const body = page.mainText ?? page.text;
  const heading = body.startsWith(page.title) ? page.author : page.title;
  return {
    link: page.url,
    images: page.images.slice(0, page.product ? PRODUCT_FORWARD_IMAGES_MAX : PAGE_FORWARD_IMAGES_MAX),
    opening: [heading, source].filter(Boolean).map(escapePostMarkdown).join('\n'),
    body: escapePostMarkdown(body),
    closing: [replies, page.archived?.url ?? page.url].filter(Boolean).join('\n'),
  };
}
